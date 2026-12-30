-- 237: "Not sent" on a CRM mail draft hides it instead of deleting it.
-- Seen on 30 Dec: a mail was answered "not yet", taken off the list with "Not sent", and then sent from Outlook.
-- The entry was gone, so the mail never showed under "Sent". Now the hidden draft is still known: when Outlook shows
-- the sent copy (or the customer opens it / answers it), it comes back under "Sent" by itself.
-- Also: an admin / manager pressing "Sent" on a teammate's draft really marks it (before, the page said so and nothing changed).

alter table public.email_messages add column if not exists dropped_at timestamptz;
comment on column public.email_messages.dropped_at is 'the person said "Not sent": hidden from every list while it is a draft; cleared when it turns out to be sent';

-- nobody sets it by hand: only mail_draft() below
create or replace function public.guard_dropped() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or public.sys_on() then return new; end if;
  if tg_op = 'INSERT' then new.dropped_at := null;
  elsif new.dropped_at is distinct from old.dropped_at then raise exception 'Permission denied'; end if;
  return new;
end $$;
drop trigger if exists email_guard_dropped on public.email_messages;
create trigger email_guard_dropped before insert or update on public.email_messages for each row execute function public.guard_dropped();

create or replace function public.email_sent_auto() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.direction = 'out' and old.sent_state = 'draft' and new.sent_state = 'draft'
     and ((new.opened_at is not null and old.opened_at is null) or (new.receipt_at is not null and old.receipt_at is null)) then
    new.sent_state := 'sent'; new.sent_how := 'opened';
  end if;
  -- a hidden draft and the Outlook reader: one sent copy = one mail. When another mail of the same conversation explains
  -- the copy (a newer one, one still waiting, or one whose copy is not linked yet), the hidden draft stays hidden.
  if old.dropped_at is not null and old.sent_state = 'draft' and new.sent_state = 'sent' and new.sent_how = 'outlook'
     and exists (select 1 from email_messages x where x.user_id = old.user_id and x.thread_id = old.thread_id and x.id <> old.id
                   and x.direction = 'out' and x.dropped_at is null
                   and (x.sent_state = 'draft' or x.created_at > old.created_at or (x.external_id is null and x.files_at is null))) then
    new.sent_state := 'draft'; new.sent_how := old.sent_how;
  end if;
  if new.sent_state = 'sent' and new.dropped_at is not null then new.dropped_at := null; end if;
  return new;
end $$;

-- the answer to "was it sent?": sent | drop (not sent → off the list) | back (undo of drop)
create or replace function public.mail_draft(p_ids bigint[], p_do text) returns int language plpgsql security definer set search_path to 'public' as $$
declare n int; ids bigint[];
begin
  if auth.uid() is null or not public.is_active() then raise exception 'Permission denied'; end if;
  if p_do is null or p_do not in ('sent', 'drop', 'back') then raise exception 'Bad request'; end if;
  select array_agg(m.id) into ids from email_messages m
   where m.id = any(p_ids[1:500]) and m.direction = 'out' and m.sent_state = 'draft'
     and (m.user_id = any(public.my_people()) or public.sees_all());
  if ids is null then return 0; end if;
  if p_do = 'sent' then
    update email_messages set sent_state = 'sent' where id = any(ids);
  else
    perform set_config('crm.sys', 'on', true);
    update email_messages set dropped_at = case when p_do = 'drop' then now() end,
           said_no_at = case when p_do = 'drop' then coalesce(said_no_at, now()) else said_no_at end where id = any(ids);
  end if;
  get diagnostics n = row_count;
  perform set_config('crm.sys', 'off', true);
  return n;
end $$;
revoke all on function public.mail_draft(bigint[], text) from public, anon;
grant execute on function public.mail_draft(bigint[], text) to authenticated;
revoke all on function public.guard_dropped() from public, anon, authenticated;
