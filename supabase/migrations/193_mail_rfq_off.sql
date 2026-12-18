-- 193 · No RFQs from mail (owner, 18 Dec 2026: "rfq mails se pull karna band karde")
--   outlook-sync / mail-sync turn an enquiry-looking mail into a lead + an RFQ (+ a "📧 Enquiry mail aayi" alert).
--   One switch stops all of it, in the database, for every way in (Outlook server sync, Outlook from the page, Gmail script):
--     • the RFQ is not inserted          (rfqs.source_ref 'ol-…' / 'gm-…' = made from a mail)
--     • its new lead is not inserted     (leads.source_ref 'rfq-ol-…' / 'rfq-gm-…')
--     • no "enquiry mail" notification
--     • the mail's log line says skip (so Watchtower doesn't call it a failed RFQ)
--   Replies, files, read receipts and sent mail are not touched. RFQs by hand, website form, IndiaMART API, portals: unchanged.
--   Turn back on: update settings set value = '{"on": true}' where key = 'mail_rfq';
insert into public.settings(key, value) values ('mail_rfq', '{"on": false}'::jsonb) on conflict (key) do nothing;

create or replace function public.mail_rfq_on() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select (value->>'on')::boolean from public.settings where key = 'mail_rfq'), false)
$$;
revoke all on function public.mail_rfq_on() from public, anon;

create or replace function public.mail_rfq_gate() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if public.mail_rfq_on() then return new; end if;
  -- one branch per table (a row only has its own table's columns)
  if tg_table_name = 'rfqs' then
    if new.source_ref ~ '^(ol|gm)-' then return null; end if;
  elsif tg_table_name = 'leads' then
    if new.source_ref ~ '^rfq-(ol|gm)-' then return null; end if;
  elsif tg_table_name = 'notifications' then
    if new.kind = 'enquiry_mail' then return null; end if;
  elsif tg_table_name = 'mail_enquiry_log' then
    if new.result in ('rfq', 'duplicate', 'incomplete', 'error') then
      new.result := 'skip'; new.reason := 'mail → RFQ band hai (settings.mail_rfq)'; new.rfq_id := null;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.mail_rfq_gate() from public, anon, authenticated;

drop trigger if exists a0_mail_rfq_off on public.rfqs;
create trigger a0_mail_rfq_off before insert on public.rfqs for each row execute function public.mail_rfq_gate();
drop trigger if exists a0_mail_rfq_off on public.leads;
create trigger a0_mail_rfq_off before insert on public.leads for each row execute function public.mail_rfq_gate();
drop trigger if exists a0_mail_rfq_off on public.notifications;
create trigger a0_mail_rfq_off before insert on public.notifications for each row when (new.kind = 'enquiry_mail') execute function public.mail_rfq_gate();
drop trigger if exists a0_mail_rfq_off on public.mail_enquiry_log;
create trigger a0_mail_rfq_off before insert on public.mail_enquiry_log for each row execute function public.mail_rfq_gate();
