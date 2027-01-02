-- 255 · One mail can carry several quotations, and a mail can be a real reply in the customer's conversation (loop).
--   quote_ids  all quotations of the mail, in order (only when there are two or more; quote_id stays the first one). No foreign key on purpose:
--              a deleted quotation simply is not found, and is found again when it comes back from the recycle bin.
--   draft_id   the Outlook draft the CRM made, draft_mid its Message-ID: several drafts can now sit in ONE conversation,
--              so the Outlook reader has to know which of them really went out.
alter table public.email_messages
  add column if not exists quote_ids bigint[],
  add column if not exists draft_id text,
  add column if not exists draft_mid text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'email_quote_ids_ok') then
    alter table public.email_messages add constraint email_quote_ids_ok check (quote_ids is null or cardinality(quote_ids) between 2 and 20);
    alter table public.email_messages add constraint email_draft_ref_ok check (length(draft_id) <= 400 and length(draft_mid) <= 500);
  end if;
end $$;
create index if not exists email_quote_ids_idx on public.email_messages using gin (quote_ids) where quote_ids is not null;

create or replace function public.guard_email() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare v_ids bigint[];
begin
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 and public.fk_null_ok(tg_relid, to_jsonb(old), to_jsonb(new)) then return new; end if;
  if auth.uid() is null or public.sys_on() then
    new.counterpart := lower(trim(new.counterpart));
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.direction <> 'out' then raise exception 'Permission denied'; end if;
    new.user_id := auth.uid(); new.created_at := now(); new.is_read := true; new.sent_state := 'draft'; new.sent_how := null; new.said_no_at := null;
    new.counterpart := lower(trim(new.counterpart));
    new.quote_gone := null; new.reply_to := null; new.msg_id := null;
    if new.provider is distinct from 'outlook' then new.draft_id := null; new.draft_mid := null; end if;
    if new.quote_ids is not null then       -- several quotations: all of this customer
      select array_agg(q.id order by array_position(new.quote_ids, q.id)) into v_ids from public.quotations q
       where q.id = any(new.quote_ids[1:20]) and q.lead_id is not distinct from new.lead_id;
      new.quote_id := v_ids[1];
      new.quote_ids := case when cardinality(v_ids) > 1 then v_ids end;
    end if;
    if new.quote_id is not null and not exists (select 1 from public.quotations q where q.id = new.quote_id and q.lead_id is not distinct from new.lead_id) then
      new.quote_id := null;
    end if;
    new.snippet := left(regexp_replace(coalesce(new.body, ''), '\s+', ' ', 'g'), 200);
    if new.track_links is not null and (cardinality(new.track_links) > 20
        or exists (select 1 from unnest(new.track_links) u where u !~* '^https?://' or length(u) > 2000)) then
      raise exception 'Bad tracked links';
    end if;
    new.open_count := 0; new.click_count := 0; new.opened_at := null; new.last_open_at := null;
    new.open_via := null; new.receipt_at := null; new.open_notified_at := null; new.first_hit_at := null;
    return new;
  end if;
  if row(new.direction, new.user_id, new.lead_id, new.rfq_id, new.counterpart, new.subject, new.body, new.provider, new.external_id, new.created_at, new.quote_id,
         new.track_token, new.track_links, new.open_count, new.click_count, new.opened_at, new.last_open_at, new.open_via, new.receipt_at, new.open_notified_at, new.first_hit_at, new.quote_gone, new.reply_to, new.msg_id,
         new.quote_ids, new.draft_id, new.draft_mid)
     is distinct from row(old.direction, old.user_id, old.lead_id, old.rfq_id, old.counterpart, old.subject, old.body, old.provider, old.external_id, old.created_at, old.quote_id,
         old.track_token, old.track_links, old.open_count, old.click_count, old.opened_at, old.last_open_at, old.open_via, old.receipt_at, old.open_notified_at, old.first_hit_at, old.quote_gone, old.reply_to, old.msg_id,
         old.quote_ids, old.draft_id, old.draft_mid) then
    raise exception 'Permission denied';
  end if;
  if new.said_no_at is distinct from old.said_no_at or new.fu_days is distinct from old.fu_days then raise exception 'Permission denied'; end if;
  if new.sent_state is distinct from old.sent_state and not (old.sent_state = 'draft' and new.sent_state = 'sent') then raise exception 'Permission denied'; end if;
  if new.sent_state = 'sent' and old.sent_state = 'draft' then new.sent_how := 'confirmed'; elsif new.sent_how is distinct from old.sent_how then new.sent_how := old.sent_how; end if;
  return new;
end $function$;

-- which quotations is this mail about?  its own → those of the mail it answers → of the same conversation → same customer + same subject
create or replace function public.mail_quotes(m public.email_messages) returns bigint[]
language sql stable security definer set search_path to 'public' as $function$
  select nullif(array(select q.id from quotations q where q.id = any(x.ids) order by array_position(x.ids, q.id)), '{}')
  from (select coalesce(
    (select array_agg(q.id order by array_position(coalesce(m.quote_ids, array[m.quote_id]), q.id)) from quotations q where q.id = any(coalesce(m.quote_ids, array[m.quote_id]))),
    (select coalesce(e.quote_ids, array[e.quote_id]) from email_messages e where m.reply_to is not null and e.id = m.reply_to and (e.quote_id is not null or e.quote_ids is not null)),
    (select coalesce(e.quote_ids, array[e.quote_id]) from email_messages e where (e.quote_id is not null or e.quote_ids is not null) and e.thread_id = m.thread_id and e.id <> m.id and e.direction = 'out' and e.sent_state = 'sent'
      order by e.created_at desc limit 1),
    (select coalesce(e.quote_ids, array[e.quote_id]) from email_messages e where (e.quote_id is not null or e.quote_ids is not null) and e.lead_id = m.lead_id and e.id <> m.id and e.direction = 'out' and e.sent_state = 'sent'
        and e.created_at <= m.created_at and e.created_at > m.created_at - interval '120 days'
        and length(mail_subj_key(m.subject)) >= 4 and length(mail_subj_key(e.subject)) >= 4
        and (starts_with(mail_subj_key(e.subject), mail_subj_key(m.subject)) or starts_with(mail_subj_key(m.subject), mail_subj_key(e.subject)))
      order by e.created_at desc limit 1)) ids) x
$function$;
revoke all on function public.mail_quotes(public.email_messages) from public, anon, authenticated;
create or replace function public.mail_quote(m public.email_messages) returns bigint
language sql stable security definer set search_path to 'public' as $function$ select (public.mail_quotes(m))[1] $function$;
revoke all on function public.mail_quote(public.email_messages) from public, anon, authenticated;

-- the mail really went out → every quotation in it is "sent"
create or replace function public.mail_sent_quote() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare v_sys text := current_setting('crm.sys', true);
begin
  if (new.quote_id is null and new.quote_ids is null) or new.direction <> 'out' or not (old.sent_state = 'draft' and new.sent_state = 'sent') then return null; end if;
  perform set_config('crm.sys', 'on', true);
  update quotations set status = 'sent', sent_at = coalesce(sent_at, now()) where id = any(coalesce(new.quote_ids, array[new.quote_id])) and status::text = 'draft';
  perform set_config('crm.sys', coalesce(v_sys, 'off'), true);
  return null;
end $function$;

create or replace function public.quote_fu_mail() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare v_q bigint; v_qs bigint[]; r record; v_ours boolean;
begin
  if public.undoing() then return null; end if;
  if new.direction = 'out' then
    if new.sent_state <> 'sent' or (tg_op = 'UPDATE' and old.sent_state = 'sent') or new.bulk then return null; end if;
    v_qs := mail_quotes(new);
    if v_qs is not null then
      -- quotations that went out in one mail are followed up together
      v_qs := v_qs || array(select distinct x.id from email_messages e cross join lateral unnest(e.quote_ids) x(id) join quote_fu f on f.quote_id = x.id
                             where e.quote_ids && v_qs and e.direction = 'out' and e.sent_state = 'sent' and e.id <> new.id and f.due_at is not null and x.id <> all(v_qs));
      foreach v_q in array v_qs loop perform quote_fu_sent(v_q, new.created_at, new.user_id); end loop;
    elsif new.lead_id is not null and new.rfq_id is null then          -- any other mail to this customer is a follow-up too, while one is due
      for r in select f.quote_id from quote_fu f join quotations q on q.id = f.quote_id where q.lead_id = new.lead_id and q.status = 'sent'
                  and (f.due_at is not null or (f.replied_at is not null and position(f.reply_from in new.counterpart) > 0)) loop
        perform quote_fu_sent(r.quote_id, new.created_at, new.user_id);
      end loop;
    end if;
    return null;
  end if;
  if tg_op <> 'INSERT' or new.intent in ('bounce', 'auto_reply') then return null; end if;
  v_qs := mail_quotes(new);
  if v_qs is null and new.lead_id is not null and (coalesce(new.subject, '') || ' ' || coalesce(new.snippet, '')) ~* '(quot|purchase order|proforma|\mP\.?O\.?\M)' then
    -- a fresh mail (not a reply) that talks about the quotation / their PO → the latest one that waits for them
    select array[f.quote_id] into v_qs from quote_fu f join quotations q on q.id = f.quote_id
     where q.lead_id = new.lead_id and q.status = 'sent' and f.due_at is not null order by f.sent_at desc nulls last limit 1;
  end if;
  if v_qs is null then return null; end if;
  -- an answer in a conversation answers every quotation we sent in it that still waits
  if new.thread_id is not null then
    v_qs := v_qs || array(select distinct x.id from email_messages e cross join lateral unnest(coalesce(e.quote_ids, array[e.quote_id])) x(id) join quote_fu f on f.quote_id = x.id
                           where e.user_id = new.user_id and e.thread_id = new.thread_id and e.direction = 'out' and e.sent_state = 'sent' and f.due_at is not null and x.id <> all(v_qs));
  end if;
  v_ours := is_our_mail(new.counterpart);
  foreach v_q in array v_qs loop
    continue when v_ours and not exists (select 1 from email_messages e where (e.quote_id = v_q or e.quote_ids @> array[v_q]) and e.direction = 'out' and position(new.counterpart in e.counterpart) > 0);
    continue when not exists (select 1 from quotations where id = v_q and status = 'sent');
    continue when exists (select 1 from quote_fu f where f.quote_id = v_q and f.sent_at > new.created_at + interval '1 minute');   -- an old mail read late: we already wrote back
    perform quote_fu_put(v_q, null, new.user_id);
    update quote_fu set replied_at = new.created_at, reply_user = new.user_id, reply_thread = case when new.provider = 'outlook' then new.thread_id end, reply_from = new.counterpart where quote_id = v_q;
  end loop;
  return null;
exception when others then      -- a reminder must never stop a quotation, a mail or a call from being saved
  raise warning 'quote_fu_mail: %', sqlerrm; return null;
end $function$;

create or replace function public.renewal_drop_drafts(p_ren bigint) returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare q record; n int := 0;
begin
  for q in select x.id from quotations x
            where x.renewal_id = p_ren and x.status::text = 'draft' and x.sent_at is null
              and not exists (select 1 from obfs o where o.quotation_id = x.id)
              and not exists (select 1 from proformas p where p.quotation_id = x.id)
              and not exists (select 1 from orders o where o.quotation_id = x.id)
              and not exists (select 1 from email_messages e where e.quote_id = x.id)
              and not exists (select 1 from email_messages e where e.quote_ids @> array[x.id])
              and not exists (select 1 from quotations r where r.revision_of = x.id) loop
    update renewals set quote_id = null where quote_id = q.id;
    delete from quotations where id = q.id;
    n := n + 1;
  end loop;
  return n;
end $function$;

-- an incoming mail marks the mail it answers as sent — but never an answer that is still a draft in the same conversation
CREATE OR REPLACE FUNCTION public.after_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_co text; v_kind text;
begin
  if public.undoing() then return coalesce(new, old); end if;
  if new.direction = 'out' and new.sent_state = 'draft' then return new; end if;
  if new.direction = 'in' then
    update email_messages set sent_state = 'sent', sent_how = 'reply'
     where sent_state = 'draft' and id = coalesce(new.reply_to, (
       select m.id from email_messages m
        where m.direction = 'out' and m.user_id = new.user_id and m.created_at <= new.created_at and m.created_at > new.created_at - interval '120 days'
          and m.said_no_at is null
          and ((new.lead_id is not null and m.lead_id = new.lead_id) or position(new.counterpart in m.counterpart) > 0)
          and length(mail_subj_key(new.subject)) >= 4 and length(mail_subj_key(m.subject)) >= 4
          and (starts_with(mail_subj_key(m.subject), mail_subj_key(new.subject)) or starts_with(mail_subj_key(new.subject), mail_subj_key(m.subject)))
        order by m.created_at desc, m.id desc limit 1))
       -- a draft made as an answer inside a running conversation: the customer writing again there does not mean it went out
       -- (the Outlook reader knows exactly which draft did)
       and not (draft_id is not null and exists (select 1 from email_messages x where x.user_id = email_messages.user_id and x.thread_id = email_messages.thread_id
                  and x.id <> email_messages.id and x.created_at < email_messages.created_at and (x.direction = 'in' or x.sent_state = 'sent')));
  end if;
  if new.direction = 'out' then
    if new.lead_id is not null then
      update leads set last_emailed_at = new.created_at, email_count = email_count + 1,
        last_contacted = greatest(coalesce(last_contacted, new.created_at), new.created_at)
        where id = new.lead_id;
      insert into activities(lead_id, user_id, kind, body)
        values (new.lead_id, new.user_id, 'email', '✉️ Email bheja → ' || new.counterpart || coalesce(' · ' || new.subject, ''));
    end if;
    if new.rfq_id is not null then update rfqs set last_emailed_at = new.created_at where id = new.rfq_id; end if;
    return new;
  end if;
  -- ---- incoming ----
  select company into v_co from leads where id = new.lead_id;
  v_kind := case when new.intent = 'bounce' then 'bounce' when new.intent = 'auto_reply' then 'auto' else 'reply' end;
  if v_kind = 'bounce' then
    if new.lead_id is not null then
      insert into activities(lead_id, user_id, kind, outcome, body)
        values (new.lead_id, new.user_id, 'email', 'bounce', left('⚠️ Mail nahi pahuncha (bounce) — email address check karo · ' || coalesce(new.subject, ''), 4000));
    end if;
    perform notify(new.user_id, 'bounce', '⚠️ Mail nahi pahuncha: ' || coalesce(v_co, new.counterpart_name, new.counterpart),
      case when new.snippet like 'Not delivered to: %' then substr(new.snippet, 19) || ' — ' else '' end || 'Email address galat ya band ho sakta hai — lead ka email check karo. ' || coalesce(new.subject, ''), '#/inbox/' || new.id, new.id);
  elsif v_kind = 'auto' then
    if new.lead_id is not null then
      insert into activities(lead_id, user_id, kind, outcome, body)
        values (new.lead_id, new.user_id, 'email', 'auto_reply', left('🤖 Auto reply (out of office): ' || coalesce(new.subject, '(no subject)'), 4000));
    end if;
  else
    if new.lead_id is not null then
      update leads set reply_count = reply_count + 1, last_reply_at = new.created_at where id = new.lead_id;
      insert into activities(lead_id, user_id, kind, outcome, body)
        values (new.lead_id, new.user_id, 'email', 'reply', '📩 Reply aaya: ' || coalesce(new.subject, '(no subject)'));
    end if;
    perform notify(new.user_id, 'reply', '📩 Reply: ' || coalesce(v_co, new.counterpart_name, new.counterpart),
      coalesce(new.subject, '') || case when new.intent is not null and new.intent <> 'other' then ' · ' || new.intent else '' end,
      '#/inbox/' || new.id, new.id);
  end if;
  return new;
end $function$;
