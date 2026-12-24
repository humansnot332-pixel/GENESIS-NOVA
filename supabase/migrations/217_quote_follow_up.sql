-- 217 · Quotation follow-up by itself
--   A quotation goes out                → follow-up 2 days later at 11:00 (Sunday → Monday): card + bell + phone, like any follow-up.
--   The customer replies / answers online → the follow-up goes away.
--   We mail them again (from the CRM, or straight from Outlook) → it comes back, 2 days later.
--   Won / lost                          → gone.
--   It sits on the QUOTATION (not only on the customer), so a repeat customer whose lead is already "won" gets one too.
--   On an open lead the lead's own follow-up carries the same time and the two move together: one reminder, not two.
create table if not exists public.quote_fu (
  quote_id    bigint primary key references public.quotations(id) on delete cascade,
  user_id     uuid references public.profiles(id) on delete set null,      -- who is reminded
  due_at      timestamptz,                                                 -- null = nothing to do now
  sent_at     timestamptz,                                                 -- our last mail / message about it
  replied_at  timestamptz,                                                 -- the customer answered (null again once we write back)
  reply_user  uuid references public.profiles(id) on delete set null,      -- whose mailbox the answer is in,
  reply_thread text,                                                       -- in which conversation,
  reply_from  text                                                         -- from whom
);
create index if not exists quote_fu_due on public.quote_fu(user_id, due_at) where due_at is not null;
create index if not exists quote_fu_u1 on public.quote_fu(reply_user) where reply_user is not null;
create index if not exists email_quote_idx on public.email_messages(quote_id) where quote_id is not null;
alter table public.quote_fu enable row level security;
revoke all on public.quote_fu from anon, authenticated;
grant select on public.quote_fu to authenticated;
drop policy if exists qfu_select on public.quote_fu;
create policy qfu_select on public.quote_fu for select to authenticated
  using ((select public.is_active()) and (user_id = (select auth.uid()) or exists (select 1 from public.quotations q where q.id = quote_id)));

-- N days on, 11:00 in India; Sunday is off
create or replace function public.fu_slot(p_from timestamptz default now(), p_days int default 2) returns timestamptz language sql stable set search_path to 'public' as $$
  select ((d + case when extract(dow from d) = 0 then 1 else 0 end) + time '11:00') at time zone 'Asia/Kolkata'
    from (select (p_from at time zone 'Asia/Kolkata')::date + p_days d) x
$$;

-- the only place that writes a follow-up; keeps an open lead's own follow-up on the same time
create or replace function public.quote_fu_put(p_quote bigint, p_due timestamptz, p_user uuid default null) returns void
 language plpgsql security definer set search_path to 'public' as $$
declare q record; v_old timestamptz; v_flag text := current_setting('crm.fu', true); v_sys text := current_setting('crm.sys', true);
begin
  select x.id, x.lead_id, x.owner_id, l.owner_id lead_owner, l.status::text st, l.next_follow_up nf into q
    from quotations x left join leads l on l.id = x.lead_id where x.id = p_quote;
  if not found then return; end if;
  select due_at into v_old from quote_fu where quote_id = p_quote;
  insert into quote_fu(quote_id, user_id, due_at) values (p_quote, coalesce(q.owner_id, q.lead_owner, p_user), p_due)
  on conflict (quote_id) do update set due_at = excluded.due_at, user_id = coalesce(q.owner_id, q.lead_owner, p_user, quote_fu.user_id);
  if q.lead_id is null or q.st in ('won', 'lost', 'junk') then return; end if;
  perform set_config('crm.fu', 'on', true); perform set_config('crm.sys', 'on', true);
  if p_due is null then
    -- another open quotation of this customer may still be waiting: the lead takes that time
    if q.nf = v_old then
      update leads set next_follow_up = (select min(f.due_at) from quote_fu f join quotations y on y.id = f.quote_id where y.lead_id = q.lead_id and y.status = 'sent')
       where id = q.lead_id;
    end if;
  elsif q.nf is null or q.nf <= now() or q.nf = v_old or q.nf = fu_slot(now(), 1) then      -- (the last: the automatic "tomorrow")
    update leads set next_follow_up = p_due where id = q.lead_id and next_follow_up is distinct from p_due;
  end if;
  perform set_config('crm.fu', coalesce(v_flag, ''), true); perform set_config('crm.sys', coalesce(v_sys, 'off'), true);
end $$;

-- it went out (again): answered → waiting for them
create or replace function public.quote_fu_sent(p_quote bigint, p_at timestamptz, p_user uuid default null) returns void
 language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from quotations where id = p_quote and status = 'sent') then return; end if;
  perform quote_fu_put(p_quote, greatest(fu_slot(p_at), fu_slot(now(), 1)), p_user);
  update quote_fu set sent_at = p_at, replied_at = null, reply_user = null, reply_thread = null, reply_from = null where quote_id = p_quote;
end $$;

-- ---- the quotation itself
create or replace function public.quote_fu_quote() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'sent' and new.import_batch is null then perform quote_fu_sent(new.id, coalesce(new.sent_at, now()), auth.uid()); end if;
    return null;
  end if;
  if new.status = 'sent' and ((old.status is distinct from 'sent' and new.import_batch is null)
      or (old.share_token is null and new.share_token is not null and coalesce(current_setting('crm.mail_share', true), '') <> 'on')) then   -- link / WhatsApp, an old ERP one too
    perform quote_fu_sent(new.id, now(), auth.uid());
    -- a revised quotation went out: the older version needs no follow-up any more
    if new.revision_of is not null then
      perform quote_fu_put(f.quote_id, null) from quote_fu f join quotations o on o.id = f.quote_id
        where f.due_at is not null and (o.id = new.revision_of or o.revision_of = new.revision_of) and o.id <> new.id;
    end if;
  elsif new.status is distinct from old.status and old.status = 'sent' then
    perform quote_fu_put(new.id, null) where exists (select 1 from quote_fu where quote_id = new.id and due_at is not null);
  end if;
  if new.customer_response is not null and new.customer_response is distinct from old.customer_response then
    perform quote_fu_put(new.id, null);
    update quote_fu set replied_at = now(), reply_user = null, reply_thread = null, reply_from = null where quote_id = new.id;
  end if;
  if new.owner_id is distinct from old.owner_id and new.owner_id is not null then update quote_fu set user_id = new.owner_id where quote_id = new.id; end if;
  return null;
exception when others then      -- a reminder must never stop a quotation, a mail or a call from being saved
  raise warning 'quote_fu_quote: %', sqlerrm; return null;
end $$;
drop trigger if exists quotes_zz_fu on public.quotations;
create trigger quotes_zz_fu after insert or update of status, customer_response, owner_id, share_token on public.quotations for each row execute function public.quote_fu_quote();

-- ---- mails: which quotation is this mail about? its own link → same conversation → same customer + same subject
create or replace function public.mail_quote(m public.email_messages) returns bigint language sql stable security definer set search_path to 'public' as $$
  select coalesce(
    (select q.id from quotations q where q.id = m.quote_id),
    (select e.quote_id from email_messages e where e.quote_id is not null and e.thread_id = m.thread_id and e.id <> m.id and e.direction = 'out' and e.sent_state = 'sent'
      order by e.created_at desc limit 1),
    (select e.quote_id from email_messages e where e.quote_id is not null and e.lead_id = m.lead_id and e.id <> m.id and e.direction = 'out' and e.sent_state = 'sent'
        and e.created_at <= m.created_at and e.created_at > m.created_at - interval '120 days'
        and length(mail_subj_key(m.subject)) >= 4 and length(mail_subj_key(e.subject)) >= 4
        and (starts_with(mail_subj_key(e.subject), mail_subj_key(m.subject)) or starts_with(mail_subj_key(m.subject), mail_subj_key(e.subject)))
      order by e.created_at desc limit 1))
$$;
-- one of us (a colleague in Cc answering "I'm on leave" / "ok" is not the customer)
create or replace function public.is_our_mail(a text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from profiles p where lower(p.email) = lower(a)
     or (split_part(lower(p.email), '@', 2) = split_part(lower(a), '@', 2)
         and split_part(lower(a), '@', 2) !~ '^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|rediffmail|icloud|me|aol|proton|protonmail|zoho|zohomail)\.'))
$$;

create or replace function public.quote_fu_mail() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_q bigint; r record;
begin
  if public.undoing() then return null; end if;
  if new.direction = 'out' then
    if new.sent_state <> 'sent' or (tg_op = 'UPDATE' and old.sent_state = 'sent') or new.bulk then return null; end if;
    v_q := mail_quote(new);
    if v_q is not null then perform quote_fu_sent(v_q, new.created_at, new.user_id);
    elsif new.lead_id is not null and new.rfq_id is null then          -- any other mail to this customer is a follow-up too, while one is due
      for r in select f.quote_id from quote_fu f join quotations q on q.id = f.quote_id where q.lead_id = new.lead_id and q.status = 'sent'
                  and (f.due_at is not null or (f.replied_at is not null and position(f.reply_from in new.counterpart) > 0)) loop
        perform quote_fu_sent(r.quote_id, new.created_at, new.user_id);
      end loop;
    end if;
    return null;
  end if;
  if tg_op <> 'INSERT' or new.intent in ('bounce', 'auto_reply') then return null; end if;
  v_q := mail_quote(new);
  if v_q is null and new.lead_id is not null and (coalesce(new.subject, '') || ' ' || coalesce(new.snippet, '')) ~* '(quot|purchase order|proforma|\mP\.?O\.?\M)' then
    -- a fresh mail (not a reply) that talks about the quotation / their PO → the latest one that waits for them
    select f.quote_id into v_q from quote_fu f join quotations q on q.id = f.quote_id
     where q.lead_id = new.lead_id and q.status = 'sent' and f.due_at is not null order by f.sent_at desc nulls last limit 1;
  end if;
  if v_q is null then return null; end if;
  if is_our_mail(new.counterpart) and not exists (select 1 from email_messages e where e.quote_id = v_q and e.direction = 'out' and position(new.counterpart in e.counterpart) > 0) then return null; end if;
  if not exists (select 1 from quotations where id = v_q and status = 'sent') then return null; end if;
  if exists (select 1 from quote_fu f where f.quote_id = v_q and f.sent_at > new.created_at + interval '1 minute') then return null; end if;   -- an old mail read late: we already wrote back
  perform quote_fu_put(v_q, null, new.user_id);
  update quote_fu set replied_at = new.created_at, reply_user = new.user_id, reply_thread = case when new.provider = 'outlook' then new.thread_id end, reply_from = new.counterpart where quote_id = v_q;
  return null;
exception when others then      -- a reminder must never stop a quotation, a mail or a call from being saved
  raise warning 'quote_fu_mail: %', sqlerrm; return null;
end $$;
drop trigger if exists email_zz_fu on public.email_messages;
create trigger email_zz_fu after insert or update of sent_state on public.email_messages for each row execute function public.quote_fu_mail();

-- ---- the customer was called / messaged while the follow-up was due → next one in 2 days (a date chosen in the call form then wins)
create or replace function public.quote_fu_contact() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  if public.undoing() or new.lead_id is null or new.user_id is null then return null; end if;
  for r in select f.quote_id from quote_fu f join quotations q on q.id = f.quote_id
            where q.lead_id = new.lead_id and q.status = 'sent' and f.due_at < (((now() at time zone 'Asia/Kolkata')::date + 1)::timestamp at time zone 'Asia/Kolkata') loop
    perform quote_fu_put(r.quote_id, fu_slot());
  end loop;
  return null;
exception when others then      -- a reminder must never stop a quotation, a mail or a call from being saved
  raise warning 'quote_fu_contact: %', sqlerrm; return null;
end $$;
drop trigger if exists activities_aa_fu on public.activities;
create trigger activities_aa_fu after insert on public.activities for each row when (new.kind in ('call', 'whatsapp', 'meeting')) execute function public.quote_fu_contact();

-- ---- the lead's follow-up was moved / cleared by a person → its quotation's one goes along; lead lost / junk → none
create or replace function public.quote_fu_lead() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status is distinct from old.status and new.status in ('lost', 'junk') then
    update quote_fu f set due_at = null from quotations q where q.id = f.quote_id and q.lead_id = new.id and f.due_at is not null;
    return null;
  end if;
  if coalesce(current_setting('crm.fu', true), '') = 'on' or auth.uid() is null or public.undoing() or new.next_follow_up is not distinct from old.next_follow_up
     or old.next_follow_up is null or new.status in ('won', 'lost', 'junk') or (new.next_follow_up is null and public.sys_on()) then return null; end if;
  update quote_fu f set due_at = new.next_follow_up from quotations q where q.id = f.quote_id and q.lead_id = new.id and q.status = 'sent' and f.due_at = old.next_follow_up;
  return null;
exception when others then      -- a reminder must never stop a quotation, a mail or a call from being saved
  raise warning 'quote_fu_lead: %', sqlerrm; return null;
end $$;
drop trigger if exists leads_zz_fu on public.leads;
create trigger leads_zz_fu after update of next_follow_up, status on public.leads for each row
  when (old.next_follow_up is distinct from new.next_follow_up or old.status is distinct from new.status) execute function public.quote_fu_lead();

-- ---- buttons: Done (→ 2 days on) / another time / set one
create or replace function public.quote_fu_set(p_quote bigint, p_at timestamptz default null, p_done boolean default false) returns timestamptz
 language plpgsql security definer set search_path to 'public' as $$
declare q record; v timestamptz;
begin
  if auth.uid() is null or not public.is_active() then raise exception 'Permission denied'; end if;
  select x.id, x.status, x.lead_id, x.quote_no, x.owner_id, l.owner_id lead_owner, f.user_id fu into q
    from quotations x left join leads l on l.id = x.lead_id left join quote_fu f on f.quote_id = x.id where x.id = p_quote;
  if not found or not coalesce(public.is_manager() or auth.uid() in (q.owner_id, q.lead_owner, q.fu), false) then raise exception 'Permission denied'; end if;
  if q.status <> 'sent' then return null; end if;
  if p_at is not null and p_at not between now() - interval '5 minutes' and now() + interval '1 year' then raise exception 'Follow-up ka time galat hai'; end if;
  v := coalesce(p_at, fu_slot());
  perform quote_fu_put(p_quote, v, auth.uid());
  update quote_fu set replied_at = null, reply_user = null, reply_thread = null, reply_from = null where quote_id = p_quote;
  if p_done and q.lead_id is not null then
    insert into activities(lead_id, user_id, kind, body) values (q.lead_id, auth.uid(), 'note', '✔ Quotation follow-up kiya: ' || q.quote_no);
  end if;
  return v;
end $$;

-- ---- a mail about a quotation: the lead's own follow-up takes the same time (was: 3 days to the minute)
do $do$ declare s text; a text; begin
  s := pg_get_functiondef('public.email_counted()'::regprocedure);
  if s !~ 'mail_quote' then
    a := 'if new.fu_days is not null then';
    if position(a in s) = 0 then raise exception 'email_counted changed'; end if;
    s := replace(s, a, $x$if public.mail_quote(new) is not null then
      update leads set next_follow_up = public.fu_slot() where id = new.lead_id and (next_follow_up is null or next_follow_up < now());
    elsif new.fu_days is not null then$x$);
    execute s;
  end if;
  s := pg_get_functiondef('public.auto_follow_up()'::regprocedure);
  if s !~ 'quote_fu' then
    a := 'if new.user_id is null and not hot then return new; end if;';
    if position(a in s) = 0 then raise exception 'auto_follow_up changed'; end if;
    s := replace(s, a, a || $x$
  -- the customer answered about a quotation: its follow-up goes away, no new one the next day
  if new.kind = 'email' and new.outcome in ('reply', 'auto_reply', 'bounce')
     and exists (select 1 from quote_fu f join quotations q on q.id = f.quote_id where q.lead_id = new.lead_id and q.status = 'sent') then return new; end if;$x$);
    execute s;
  end if;
  s := pg_get_functiondef('public.badge_counts()'::regprocedure);
  if s !~ 'quote_fu' then
    a := $x$and l.status in ('new','contacted','interested','quote_sent','demo','negotiation')),
    'notif'$x$;
    if position(a in s) = 0 then raise exception 'badge_counts changed'; end if;
    s := replace(s, a, $x$and l.status in ('new','contacted','interested','quote_sent','demo','negotiation'))
                + (select count(*) from quote_fu f join quotations q on q.id = f.quote_id left join leads l on l.id = q.lead_id
                    where f.user_id = me and f.due_at <= eod and q.status = 'sent'
                      and not (l.owner_id is not distinct from me and l.next_follow_up is not distinct from f.due_at and l.status in ('new','contacted','interested','quote_sent','demo','negotiation'))),
    'notif'$x$);
    execute s;
  end if;
  -- bell + phone at the time; the lead's reminder is dropped when its quotation's one is the same moment
  s := pg_get_functiondef('public.task_due_tick()'::regprocedure);
  if s !~ 'quote_fu' then
    a := $x$and l.status in ('new','contacted','interested','quote_sent','demo','negotiation')
    )$x$;
    if position(a in s) = 0 then raise exception 'task_due_tick changed'; end if;
    s := replace(s, a, $x$and l.status in ('new','contacted','interested','quote_sent','demo','negotiation')
         and not exists (select 1 from quote_fu f join quotations q on q.id = f.quote_id where q.lead_id = l.id and q.status = 'sent' and f.due_at = l.next_follow_up and f.user_id = l.owner_id)
      union all
      select 'quote', q.id, f.due_at, f.user_id, 'Quotation follow-up: ' || q.quote_no, coalesce(l.company, q.to_party->>'name')
        from quote_fu f join quotations q on q.id = f.quote_id left join leads l on l.id = q.lead_id
       where f.due_at > now() - interval '15 minutes' and f.due_at <= now() and q.status = 'sent'
    )$x$);
    execute s;
  end if;
end $do$;
do $do$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.task_alerts'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'followup' and pg_get_constraintdef(oid) !~ 'quote';
  if c is not null then execute format('alter table public.task_alerts drop constraint %I', c); alter table public.task_alerts add constraint task_alerts_kind_check check (kind in ('task', 'followup', 'quote')); end if;
end $do$;

-- ---- our answer went straight from Outlook (not through the CRM): edge function quote-replies looks in Sent Items every 5 minutes
create or replace function public.quote_replies_open() returns table(quote_id bigint, email text, thread text, reply_from text, replied_at timestamptz)
 language sql stable security definer set search_path to 'public' as $$
  select f.quote_id, lower(p.email), f.reply_thread, lower(f.reply_from), f.replied_at
    from quote_fu f join quotations q on q.id = f.quote_id join profiles p on p.id = f.reply_user
   where f.replied_at > now() - interval '14 days' and f.reply_thread is not null and q.status = 'sent' and p.active and p.outlook_on
   order by f.replied_at desc limit 40
$$;
create or replace function public.quote_replies_kick() returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from quote_replies_open()) or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  perform net.http_post(url := 'https://broeopflwofwffjoalfh.supabase.co/functions/v1/quote-replies', body := '{}'::jsonb, params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret' limit 1)),
    timeout_milliseconds := 40000);
end $$;
do $do$ begin
  if to_regnamespace('cron') is not null then perform cron.schedule('crm-quote-replies', '*/5 * * * *', 'select public.quote_replies_kick()'); end if;
end $do$;

revoke all on function public.quote_fu_put(bigint, timestamptz, uuid), public.quote_fu_sent(bigint, timestamptz, uuid), public.quote_replies_open(), public.quote_replies_kick(),
  public.mail_quote(public.email_messages), public.is_our_mail(text), public.quote_fu_quote(), public.quote_fu_mail(), public.quote_fu_contact(), public.quote_fu_lead() from public, anon, authenticated;
grant execute on function public.quote_fu_sent(bigint, timestamptz, uuid), public.quote_replies_open() to service_role;
revoke all on function public.quote_fu_set(bigint, timestamptz, boolean) from public, anon;
grant execute on function public.quote_fu_set(bigint, timestamptz, boolean) to authenticated;

-- ---- buying rate typed in the quotation (vendor's rate with / without GST + margin) → the same private table the OBF reads
do $do$ declare c text; begin
  if to_regclass('public.quote_costs') is null then return; end if;
  select conname into c from pg_constraint where conrelid = 'public.quote_costs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'pcb' and pg_get_constraintdef(oid) !~ 'calc';
  if c is not null then execute format('alter table public.quote_costs drop constraint %I', c); alter table public.quote_costs add constraint quote_costs_source_check check (source in ('pcb', 'calc')); end if;
end $do$;

-- ---- quotations already out (made or mailed in the CRM in the last 7 days): start now, nothing earlier than tomorrow
do $do$ declare r record; e email_messages; begin
  if exists (select 1 from quote_fu) then return; end if;
  for r in select q.id, q.owner_id, greatest(q.sent_at, max(m.created_at)) at, l.last_reply_at from quotations q left join leads l on l.id = q.lead_id
             left join email_messages m on m.quote_id = q.id and m.direction = 'out' and m.sent_state = 'sent'
            where q.status = 'sent' and (q.import_batch is null or m.id is not null) group by q.id, l.last_reply_at loop
    if r.at > now() - interval '7 days' then perform quote_fu_sent(r.id, r.at, null);
    elsif r.last_reply_at > r.at then insert into quote_fu(quote_id, user_id, sent_at, replied_at) values (r.id, r.owner_id, r.at, r.last_reply_at) on conflict do nothing; end if;
  end loop;
  for e in select * from email_messages where direction = 'in' and created_at > now() - interval '7 days' and coalesce(intent, '') not in ('bounce', 'auto_reply') order by created_at loop
    if (select sent_at < e.created_at from quote_fu where quote_id = mail_quote(e))
       and (not is_our_mail(e.counterpart) or exists (select 1 from email_messages o where o.quote_id = mail_quote(e) and o.direction = 'out' and position(e.counterpart in o.counterpart) > 0)) then
      perform quote_fu_put(mail_quote(e), null);
      update quote_fu set replied_at = e.created_at, reply_user = e.user_id, reply_thread = e.thread_id, reply_from = e.counterpart where quote_id = mail_quote(e);
    end if;
  end loop;
end $do$;
