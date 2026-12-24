-- 218 · An automatic "I'm on leave" mail is not a reply: it stays in the Inbox list (🤖 Auto-reply) but is not counted as unread.
--   A bounce still counts: that mail never arrived and somebody has to act.
create or replace function public.auto_reply_read() returns trigger language plpgsql set search_path to 'public' as $$
begin new.is_read := true; return new; end $$;
revoke all on function public.auto_reply_read() from public, anon, authenticated;
drop trigger if exists email_auto_read on public.email_messages;
create trigger email_auto_read before insert on public.email_messages for each row
  when (new.direction = 'in' and new.intent = 'auto_reply') execute function public.auto_reply_read();
update public.email_messages set is_read = true where direction = 'in' and intent = 'auto_reply' and not is_read;
