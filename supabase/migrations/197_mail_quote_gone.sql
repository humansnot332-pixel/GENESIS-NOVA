-- 197 · A mail's quotation is remembered even after the quotation is deleted
--   Problem: a quotation mailed and then deleted → the mail's quote_id went NULL (ON DELETE SET NULL) → when the
--   customer replied, the Inbox GUESSED a quotation from the lead's old ones and showed the wrong one.
--   Now: just before a quotation is deleted, every mail that carried it keeps a note of it (email_messages.quote_gone:
--   id, number, total, when). The Inbox then says "this quotation went with your mail — it was deleted", never a guess.
--   Undo of the delete (the quotation comes back with the same id) puts the link back.
alter table public.email_messages add column if not exists quote_gone jsonb
  check (quote_gone is null or jsonb_typeof(quote_gone) = 'object');
create index if not exists email_messages_quote_idx on public.email_messages (quote_id) where quote_id is not null;

-- users can never write quote_gone themselves (only the triggers below, as the system)
create or replace function public.guard_email()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  -- a linked record was deleted: the database itself empties the link (ON DELETE SET NULL)
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 and public.fk_null_ok(tg_relid, to_jsonb(old), to_jsonb(new)) then return new; end if;
  if auth.uid() is null or public.sys_on() then
    new.counterpart := lower(trim(new.counterpart));
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.direction <> 'out' then raise exception 'Permission denied'; end if;
    new.user_id := auth.uid(); new.created_at := now(); new.is_read := true; new.sent_state := 'draft'; new.sent_how := null; new.said_no_at := null;
    new.counterpart := lower(trim(new.counterpart));
    new.quote_gone := null;
    -- the quotation this mail carried: only one of the same lead (else the link is dropped, the mail still goes in)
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
         new.track_token, new.track_links, new.open_count, new.click_count, new.opened_at, new.last_open_at, new.open_via, new.receipt_at, new.open_notified_at, new.first_hit_at, new.quote_gone)
     is distinct from row(old.direction, old.user_id, old.lead_id, old.rfq_id, old.counterpart, old.subject, old.body, old.provider, old.external_id, old.created_at, old.quote_id,
         old.track_token, old.track_links, old.open_count, old.click_count, old.opened_at, old.last_open_at, old.open_via, old.receipt_at, old.open_notified_at, old.first_hit_at, old.quote_gone) then
    raise exception 'Permission denied';
  end if;
  if new.said_no_at is distinct from old.said_no_at or new.fu_days is distinct from old.fu_days then raise exception 'Permission denied'; end if;
  if new.sent_state is distinct from old.sent_state and not (old.sent_state = 'draft' and new.sent_state = 'sent') then raise exception 'Permission denied'; end if;
  if new.sent_state = 'sent' and old.sent_state = 'draft' then new.sent_how := 'confirmed'; elsif new.sent_how is distinct from old.sent_how then new.sent_how := old.sent_how; end if;
  return new;
end $function$;

-- before a quotation goes: the mails that carried it keep its number
create or replace function public.quote_gone_mark() returns trigger
 language plpgsql security definer set search_path to 'public' as $function$
declare v_sys text := current_setting('crm.sys', true);
begin
  if not exists (select 1 from email_messages where quote_id = old.id) then return old; end if;
  perform set_config('crm.sys', 'on', true);
  update email_messages set quote_gone = jsonb_build_object('id', old.id, 'no', old.quote_no, 'total', old.grand_total,
           'date', coalesce(old.quote_date::text, old.created_at::date::text), 'at', now())
   where quote_id = old.id;
  perform set_config('crm.sys', coalesce(v_sys, 'off'), true);
  return old;
end $function$;
drop trigger if exists quotes_gone_mark on public.quotations;
create trigger quotes_gone_mark before delete on public.quotations for each row execute function public.quote_gone_mark();

-- the delete undone (the same quotation id back) → the mails link to it again
create or replace function public.quote_gone_back() returns trigger
 language plpgsql security definer set search_path to 'public' as $function$
declare v_sys text := current_setting('crm.sys', true);
begin
  if not exists (select 1 from email_messages where quote_gone is not null and quote_id is null and (quote_gone->>'id') = new.id::text) then return null; end if;
  perform set_config('crm.sys', 'on', true);
  update email_messages set quote_id = new.id, quote_gone = null
   where quote_gone is not null and quote_id is null and (quote_gone->>'id') = new.id::text and lead_id is not distinct from new.lead_id;
  perform set_config('crm.sys', coalesce(v_sys, 'off'), true);
  return null;
end $function$;
drop trigger if exists quotes_gone_back on public.quotations;
create trigger quotes_gone_back after insert on public.quotations for each row execute function public.quote_gone_back();
revoke all on function public.quote_gone_mark() from public, anon, authenticated;
revoke all on function public.quote_gone_back() from public, anon, authenticated;

-- mails sent before this fix whose quotation was already deleted: found from the audit log
-- (same lead, the mail made within 10 min before … 60 min after the quotation was sent, and before it was deleted)
do $$
begin
  perform set_config('crm.sys', 'on', true);
  with dq as (
    select distinct on ((a.changes->>'id')::bigint) (a.changes->>'id')::bigint id, a.changes->>'quote_no' no, (a.changes->>'lead_id')::bigint lead_id,
           (a.changes->>'grand_total')::numeric tot, coalesce(a.changes->>'quote_date', left(a.changes->>'created_at', 10)) qd,
           (a.changes->>'sent_at')::timestamptz sent_at, a.at del_at
      from audit_log a
     where a.table_name = 'quotations' and a.action = 'delete' and a.changes ? 'quote_no' and a.changes->>'sent_at' is not null
     order by (a.changes->>'id')::bigint, a.at desc),
  pick as (
    select distinct on (e.id) e.id mail, dq.*
      from email_messages e join dq on dq.lead_id = e.lead_id
     where e.direction = 'out' and e.quote_id is null and e.quote_gone is null and e.created_at < dq.del_at
       and e.created_at between dq.sent_at - interval '10 minutes' and dq.sent_at + interval '60 minutes'
       and not exists (select 1 from quotations q where q.id = dq.id)
     order by e.id, abs(extract(epoch from e.created_at - dq.sent_at)))
  update email_messages e set quote_gone = jsonb_build_object('id', p.id, 'no', p.no, 'total', p.tot, 'date', p.qd, 'at', p.del_at)
    from pick p where e.id = p.mail;
  perform set_config('crm.sys', 'off', true);
end $$;
