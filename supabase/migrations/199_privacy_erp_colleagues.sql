-- 199 · "Who sees what" ON (privacy own_only): a colleague's old ERP quotations no longer show up.
-- Before: with privacy ON, a person saw every ERP-imported quotation on a customer they own, whoever made it.
--   So Srushti saw 98 of Snowie's ERP quotations because those customers are now Srushti's.
-- Now: with privacy ON, an ERP quotation shows if I made it (erp_by = my name), or it is on my customer AND it was
--   NOT made by another person who still works here (an ex-employee's or unknown maker's history stays visible).
-- Admins, managers without a team and the privacy-OFF rules do not change.

-- name keys of active staff who are not me / not my team
create or replace function public.other_staff_keys() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct public.name_key(p.full_name)) filter (where public.name_key(p.full_name) is not null), '{}')
    from public.profiles p
   where p.active and not (p.id = any(public.my_people()))
     and public.name_key(p.full_name) <> all(public.my_name_keys())
$$;
revoke all on function public.other_staff_keys() from public, anon;
grant execute on function public.other_staff_keys() to authenticated;

drop policy if exists q_select on public.quotations;
create policy q_select on public.quotations for select using (
  (select is_active()) and ((select sees_all()) or owner_id = any((select my_people())::uuid[])
    or (import_batch is not null and (
      case when (select own_only()) then
             erp_by = any((select my_name_keys())::text[])
             or (lead_id in (select l.id from public.leads l where l.owner_id = any((select my_people())::uuid[]))
                 and (erp_by is null or not (erp_by = any((select other_staff_keys())::text[]))))
           when (select erp_public()) then true
           when (select my_team()) is not null then
             lead_id in (select l.id from public.leads l where l.owner_id = any((select my_people())::uuid[]))
           else false end))));

-- share_quote: same rule as q_select
create or replace function public.share_quote(p_id bigint)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare q quotations; t text; v_people uuid[] := public.my_people(); v_lead_owner uuid; v_mgr boolean := coalesce(public.is_manager(), false);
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
  update quotations set share_token = t,
         owner_id = coalesce(owner_id, case when v_mgr then null else auth.uid() end)
   where id = p_id and (share_token is distinct from t or (owner_id is null and not v_mgr));
  return t;
end $$;
