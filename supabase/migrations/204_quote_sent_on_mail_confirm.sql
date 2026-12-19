-- =====================================================================
--  204 · A quotation sent by e-mail is "sent" only when the mail really went out
--   Problem: Quotations → ✉️ Mail made the online link at once, and making the link marked the quotation
--   "sent" (096). The CRM only opens Gmail / Outlook, so it asks "did you press Send?" — but a "No" there
--   kept only the mail as a draft: the quotation stayed "sent" (and locked).
--   Now:
--    · share_quote(p_id, p_mail => true) (the Mail button) makes the link but leaves the quotation a draft
--    · the quotation becomes "sent" when its mail is confirmed sent (the person says yes, or the customer
--      opens the mail / Outlook sees it in Sent Items: email_messages.sent_state draft → sent)
--    · or when the customer opens the online link (view_count goes up)
--    · WhatsApp, Copy link and PDF still mark it "sent" at once — every time, also when the link already existed
-- =====================================================================

-- 1) the sent stamp: not for a link made for a mail; yes when the customer opens the link
create or replace function public.quote_sent_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.share_token is null and new.share_token is not null
     and coalesce(current_setting('crm.mail_share', true), '') <> 'on' then
    new.sent_at := coalesce(new.sent_at, now());                                -- online link made = sent
    if new.status::text = 'draft' then new.status := 'sent'; end if;
  end if;
  -- the customer opened the online link → it reached them, whichever way it went
  if tg_op = 'UPDATE' and coalesce(new.view_count, 0) > coalesce(old.view_count, 0) and new.status::text = 'draft' then
    new.status := 'sent'; new.sent_at := coalesce(new.sent_at, now());
  end if;
  if new.sent_at is null and new.status::text = 'sent' then new.sent_at := now(); end if;
  return new;
end $$;

-- 2) share_quote: p_mail = the link is for a mail (the quotation stays a draft until the mail is confirmed)
drop function if exists public.share_quote(bigint);
create or replace function public.share_quote(p_id bigint, p_mail boolean default false)
 returns text language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare q quotations; t text; v_people uuid[] := public.my_people(); v_lead_owner uuid; v_mgr boolean := coalesce(public.is_manager(), false);
        v_mail boolean := coalesce(p_mail, false);
begin
  if not public.is_active() then raise exception 'Permission denied'; end if;
  select * into q from quotations where id = p_id;
  if not found then raise exception 'Permission denied'; end if;
  if not coalesce(v_mgr or q.owner_id = auth.uid() or q.owner_id = any(v_people), false) then
    if not coalesce(public.sees_all()
            or (q.import_batch is not null and case
                  when public.own_only() then (q.erp_by = any(public.my_name_keys())
                       or (q.lead_id in (select l.id from leads l where l.owner_id = any(v_people))
                           and (q.erp_by is null or not (q.erp_by = any(public.other_staff_keys())))))
                  when public.erp_public() then true
                  when public.my_team() is not null then q.lead_id in (select l.id from leads l where l.owner_id = any(v_people))
                  else false end), false) then
      raise exception 'Permission denied';
    end if;
    if q.owner_id is not null and not coalesce(public.sees_all(), false) then
      raise exception 'Ye quotation kisi aur ki hai — unse ya manager se bhejwao';
    end if;
    select owner_id into v_lead_owner from leads where id = q.lead_id;
    if v_lead_owner is not null and not coalesce(v_lead_owner = any(v_people), false) and not coalesce(public.sees_all(), false)
       and not coalesce(q.lead_id = any(public.my_line_leads()), false) then
      raise exception 'Is quotation ka customer kisi aur ke paas lock hai — pehle Request bhejo';
    end if;
  end if;
  t := q.share_token;
  if t is null then t := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_'); end if;
  if v_mail then perform set_config('crm.mail_share', 'on', true); end if;
  update quotations set share_token = t,
         owner_id = coalesce(owner_id, case when v_mgr then null else auth.uid() end),
         status = case when not v_mail and status::text = 'draft' then 'sent' else status end
   where id = p_id and (share_token is distinct from t or (owner_id is null and not v_mgr) or (not v_mail and status::text = 'draft'));
  if v_mail then perform set_config('crm.mail_share', 'off', true); end if;
  return t;
end $function$;
revoke all on function public.share_quote(bigint, boolean) from public, anon;
grant execute on function public.share_quote(bigint, boolean) to authenticated;

-- 3) its mail confirmed sent → the quotation is sent
create or replace function public.mail_sent_quote() returns trigger
 language plpgsql security definer set search_path to 'public' as $function$
declare v_sys text := current_setting('crm.sys', true);
begin
  if new.quote_id is null or new.direction <> 'out' or not (old.sent_state = 'draft' and new.sent_state = 'sent') then return null; end if;
  perform set_config('crm.sys', 'on', true);
  update quotations set status = 'sent', sent_at = coalesce(sent_at, now()) where id = new.quote_id and status::text = 'draft';
  perform set_config('crm.sys', coalesce(v_sys, 'off'), true);
  return null;
end $function$;
revoke all on function public.mail_sent_quote() from public, anon, authenticated;
drop trigger if exists email_sent_quote on public.email_messages;
create trigger email_sent_quote after update of sent_state on public.email_messages
  for each row execute function public.mail_sent_quote();
