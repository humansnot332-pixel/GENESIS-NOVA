-- 251 · A mail that went out counts everywhere, and with the time it really went out.
-- Seen on 31 Dec: the customer's side opened a CRM mail one minute before the Outlook reader found it in Sent Items. The mail became "sent", but its quotation
-- stayed "Draft" and got no follow-up: "update OF sent_state" only fires when the UPDATE itself names that column, not when a BEFORE trigger changes it.
-- The mail also showed the time the CRM had opened it (15 min ago), not the time it was sent.

-- 1) the triggers look at what really changed
drop trigger if exists email_sent_quote on public.email_messages;
create trigger email_sent_quote after update on public.email_messages for each row
  when (old.sent_state = 'draft' and new.sent_state = 'sent') execute function public.mail_sent_quote();
drop trigger if exists email_zz_fu on public.email_messages;
create trigger email_zz_fu after insert on public.email_messages for each row execute function public.quote_fu_mail();
drop trigger if exists email_zz_fu_u on public.email_messages;
create trigger email_zz_fu_u after update on public.email_messages for each row
  when (old.sent_state is distinct from new.sent_state) execute function public.quote_fu_mail();
-- the same trap on quotations: the customer opens the online link → a BEFORE trigger makes it "sent"
drop trigger if exists quotes_zy_lead on public.quotations;
create trigger quotes_zy_lead after insert on public.quotations for each row execute function public.quote_moves_lead();
drop trigger if exists quotes_zy_lead_u on public.quotations;
create trigger quotes_zy_lead_u after update on public.quotations for each row
  when (old.status is distinct from new.status) execute function public.quote_moves_lead();
drop trigger if exists quotes_zz_fu on public.quotations;
create trigger quotes_zz_fu after insert on public.quotations for each row execute function public.quote_fu_quote();
drop trigger if exists quotes_zz_fu_u on public.quotations;
create trigger quotes_zz_fu_u after update on public.quotations for each row
  when (old.status is distinct from new.status or old.customer_response is distinct from new.customer_response
        or old.owner_id is distinct from new.owner_id or old.share_token is distinct from new.share_token) execute function public.quote_fu_quote();

-- 2) sent_at = when the mail went out; created_at stays the moment the CRM opened it
alter table public.email_messages add column if not exists sent_at timestamptz;
comment on column public.email_messages.sent_at is 'outgoing mail: when it went out (created_at = when the CRM opened it). Empty while it is a draft';
-- older mails: the lead's history has the moment it was marked as sent
update public.email_messages m set sent_at = coalesce(
    (select min(a.created_at) from public.activities a where a.lead_id = m.lead_id and a.kind = 'email' and a.outcome is null
        and a.body = '✉️ Email bheja → ' || m.counterpart || coalesce(' · ' || m.subject, '')
        and a.created_at >= m.created_at and a.created_at < m.created_at + interval '60 minutes'), m.created_at)
 where m.direction = 'out' and m.sent_state = 'sent' and m.sent_at is null;

create or replace function public.mail_sent_time() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_was timestamptz; v_draft boolean := true;
begin
  if new.direction <> 'out' then new.sent_at := null; return new; end if;
  if tg_op = 'UPDATE' then v_was := old.sent_at; v_draft := old.sent_state is distinct from 'sent'; end if;
  if new.sent_state is distinct from 'sent' then new.sent_at := null;
  elsif auth.uid() is null and new.sent_at is not null and new.sent_at is distinct from v_was then null;      -- the server knows the exact time
  elsif not v_draft then new.sent_at := coalesce(v_was, new.created_at);
  elsif tg_op = 'INSERT' then new.sent_at := new.created_at;
  -- the Outlook reader looks every minute: found now = sent just now. If it had stopped, the real time is not known → the time the CRM opened it
  elsif new.sent_how in ('outlook', 'opened') and exists (select 1 from outlook_sync_state s where s.user_id = new.user_id and s.synced_at > now() - interval '5 minutes') then new.sent_at := now();
  elsif new.sent_how = 'confirmed' and new.created_at > now() - interval '60 minutes' then new.sent_at := now();
  else new.sent_at := new.created_at; end if;
  return new;
end $$;
revoke all on function public.mail_sent_time() from public, anon, authenticated;
drop trigger if exists email_sent_time on public.email_messages;      -- after email_guard and email_sent_auto (by name)
create trigger email_sent_time before insert or update on public.email_messages for each row execute function public.mail_sent_time();

-- 3) a mail security check is not the customer: Microsoft 365 opens a new mail and tries its links from Microsoft's own cloud within minutes
create or replace function public.mail_net_cloud(p_net text) returns boolean language plpgsql immutable set search_path = '' as $$
begin
  return p_net::inet <<= any (array['4.144.0.0/12', '4.160.0.0/12', '4.176.0.0/12', '4.192.0.0/12', '4.208.0.0/12', '4.224.0.0/12', '4.240.0.0/12', '13.64.0.0/11', '13.96.0.0/13', '13.104.0.0/14',
    '20.33.0.0/16', '20.34.0.0/15', '20.36.0.0/14', '20.40.0.0/13', '20.48.0.0/12', '20.64.0.0/10', '20.192.0.0/10', '40.64.0.0/10', '52.96.0.0/12', '52.112.0.0/14', '52.136.0.0/13', '52.148.0.0/14',
    '52.152.0.0/13', '52.160.0.0/11', '52.224.0.0/11', '104.40.0.0/13', '104.208.0.0/13']::inet[]);
exception when others then return false; end $$;
revoke all on function public.mail_net_cloud(text) from public, anon, authenticated;

do $do$
declare s text := pg_get_functiondef('public.mail_open_hit(text,integer,text,text,text,text)'::regprocedure); k text := $k$  elsif w = 'customer' and p_link is not null and m.created_at > now() - interval '2 minutes' then w := 'machine';   -- a mail filter trying the links
  end if;
$k$;
begin
  if position('mail_net_cloud' in s) > 0 then return; end if;
  if position(k in s) = 0 then raise exception 'mail_open_hit has changed'; end if;
  execute replace(s, k, k || $n$  if w in ('customer', 'unsure') and mail_net_cloud(n) and coalesce(m.sent_at, now()) > now() - interval '15 minutes' then w := 'machine'; end if;   -- a security check on arrival (251)
$n$);
end $do$;

-- 4) put right what this got wrong before
do $do$
declare r record;
begin
  perform set_config('crm.sys', 'on', true);
  for r in select q.id qid, m.sent_at, m.user_id from public.email_messages m join public.quotations q on q.id = m.quote_id
            where m.direction = 'out' and m.sent_state = 'sent' and m.sent_how = 'opened' and q.status::text = 'draft' and q.sent_at is null loop
    update public.quotations set status = 'sent', sent_at = r.sent_at where id = r.qid;
    perform public.quote_fu_sent(r.qid, r.sent_at, r.user_id);
  end loop;
  for r in select distinct m.id from public.ops_mail_hits h join public.email_messages m on m.id = h.mail_id
            where h.who = 'customer' and public.mail_net_cloud(h.net) and h.at < m.sent_at + interval '15 minutes' loop
    update public.ops_mail_hits h set who = 'machine' from public.email_messages m
     where m.id = r.id and h.mail_id = m.id and h.who = 'customer' and public.mail_net_cloud(h.net) and h.at < m.sent_at + interval '15 minutes';
    perform public.mail_open_recount(r.id);
  end loop;
end $do$;
