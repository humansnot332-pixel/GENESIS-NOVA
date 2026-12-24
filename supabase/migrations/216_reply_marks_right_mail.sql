-- Sent list showed mails that were never sent: any mail coming in on a customer (even a colleague's out-of-office reply)
-- marked ALL of that customer's unconfirmed mails as sent, also those answered "No, not sent".
-- Now an incoming mail proves only ONE mail: the latest one with the same subject to that customer / sender,
-- and never one answered "No".
create or replace function public.mail_subj_key(t text) returns text language sql immutable set search_path to 'public' as $$
  select trim(regexp_replace(regexp_replace(lower(coalesce(t, '')), '^(\s*(re|fw|fwd|aw|automatic reply|auto reply|autoreply|out of office|undeliverable|undelivered|read|accepted)\s*:\s*)+', ''), '[^a-z0-9]+', ' ', 'g'))
$$;

do $do$ declare s text := pg_get_functiondef('public.after_email()'::regprocedure); a int; b int;
  k1 text := 'update email_messages set sent_state = ''sent'', sent_how = ''reply'''; k2 text := 'position(new.counterpart in counterpart) > 0);';
begin
  if s ~ 'mail_subj_key' then return; end if;
  a := position(k1 in s); b := position(k2 in s);
  if a = 0 or b < a then raise exception 'after_email: the old rule was not found'; end if;
  s := left(s, a - 1) || $new$update email_messages set sent_state = 'sent', sent_how = 'reply'
     where sent_state = 'draft' and id = (
       select m.id from email_messages m
        where m.direction = 'out' and m.user_id = new.user_id and m.created_at <= new.created_at and m.created_at > new.created_at - interval '120 days'
          and m.said_no_at is null
          and ((new.lead_id is not null and m.lead_id = new.lead_id) or position(new.counterpart in m.counterpart) > 0)
          and length(mail_subj_key(new.subject)) >= 4 and length(mail_subj_key(m.subject)) >= 4
          and (starts_with(mail_subj_key(m.subject), mail_subj_key(new.subject)) or starts_with(mail_subj_key(new.subject), mail_subj_key(m.subject)))
        order by m.created_at desc, m.id desc limit 1);$new$ || substr(s, b + length(k2));
  execute s;
end $do$;
