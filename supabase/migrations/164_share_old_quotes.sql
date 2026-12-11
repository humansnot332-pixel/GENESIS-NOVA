-- 164 · Employees can mail / link the quotations they can see (v235)
-- share_quote (online link + the step before every quotation mail) allowed only a Manager or the
-- quotation's owner. The 17,982 quotations imported from the old ERP have no owner, so for everyone
-- else "Email" / "WhatsApp" / "Link" / "Print" stopped with "permission denied".
-- Now: whoever can SEE the quotation (same rule as the q_select policy) can share it, unless its
-- customer is locked by someone outside their people. An ownerless quotation becomes the sender's
-- (they followed it up — status, follow-up and Revise are theirs from now on).

create or replace function public.share_quote(p_id bigint) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare q quotations; t text; v_people uuid[] := public.my_people(); v_lead_owner uuid; v_mgr boolean := coalesce(public.is_manager(), false);
begin
  if not public.is_active() then raise exception 'Permission denied'; end if;
  select * into q from quotations where id = p_id;
  if not found then raise exception 'Permission denied'; end if;
  -- coalesce: an ownerless quotation compares as NULL, which must count as "not mine", never skip the checks
  if not coalesce(v_mgr or q.owner_id = auth.uid() or q.owner_id = any(v_people), false) then
    -- not mine: may I see it? (same as the q_select policy)
    if not coalesce(public.sees_all()
            or (q.import_batch is not null and case
                  when public.own_only() then (q.erp_by = any(public.my_name_keys()) or q.lead_id in (select l.id from leads l where l.owner_id = any(v_people)))
                  when public.erp_public() then true
                  when public.my_team() is not null then q.lead_id in (select l.id from leads l where l.owner_id = any(v_people))
                  else false end), false) then
      raise exception 'Permission denied';
    end if;
    -- someone else's quotation (it has an owner) stays theirs to send
    if q.owner_id is not null and not coalesce(public.sees_all(), false) then
      raise exception 'Ye quotation kisi aur ki hai — unse ya manager se bhejwao';
    end if;
    -- its customer is locked by someone else
    select owner_id into v_lead_owner from leads where id = q.lead_id;
    if v_lead_owner is not null and not coalesce(v_lead_owner = any(v_people), false) and not coalesce(public.sees_all(), false) then
      raise exception 'Is quotation ka customer kisi aur ke paas lock hai — pehle Request bhejo';
    end if;
  end if;
  t := q.share_token;
  if t is null then t := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_'); end if;
  update quotations set share_token = t,
         owner_id = coalesce(owner_id, case when v_mgr then null else auth.uid() end)   -- an ownerless (old ERP) quotation becomes the sender's
   where id = p_id and (share_token is distinct from t or (owner_id is null and not v_mgr));
  return t;
end $$;
revoke all on function public.share_quote(bigint) from public, anon;
grant execute on function public.share_quote(bigint) to authenticated;
