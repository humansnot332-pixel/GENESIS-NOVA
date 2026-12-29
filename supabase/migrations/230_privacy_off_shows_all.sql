-- 230 · "Who sees what" OFF really means everyone sees everyone's data.
-- Before: the switch said "Everyone sees all · OFF", but
--   · people in a team were always "own data only", whatever the switch said, and
--   · quotations, renewals, orders, invoices, payments and proformas made in the CRM never opened for colleagues.
-- Now, with the switch OFF, every employee (in a team or not) can SEE leads, call history, RFQs, quotations, renewals,
-- orders, invoices, payments, proformas and tickets of the others. Changing them stays with the owner, the team's
-- Manager and the Admin: no write rule is touched here.
-- Still private, switch or not: OBFs and vendor POs (purchase cost, margin), mails, chat, tasks, visits, attendance, HR.
-- The old ERP data keeps its own switch (Company settings). HR people never see sales data (migration 222; now also not the old ERP quotations and renewals).
-- With the switch ON nothing changes, except that buying rates of a quotation (quote_costs) are now closed to the Manager of another team.

create or replace function public.scoped() returns boolean
language sql stable security definer set search_path = public as $$
  select public.own_only() or not public.pool_ok()
$$;

create or replace function public.open_view() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_active() and not public.scoped()
$$;
revoke all on function public.open_view() from public, anon;
grant execute on function public.open_view() to authenticated, service_role;

drop policy if exists q_select on public.quotations;
create policy q_select on public.quotations for select using (
  (select is_active()) and ((select sees_all()) or owner_id = any((select my_people())::uuid[])
    or (import_batch is null and (select open_view()))
    or (import_batch is not null and (
      case when (select own_only()) then
             erp_by = any((select my_name_keys())::text[])
             or (lead_id in (select l.id from public.leads l where l.owner_id = any((select my_people())::uuid[]))
                 and (erp_by is null or not (erp_by = any((select other_staff_keys())::text[]))))
           when (select erp_public()) then (select pool_ok())
           when (select my_team()) is not null then
             lead_id in (select l.id from public.leads l where l.owner_id = any((select my_people())::uuid[]))
           else false end))));

drop policy if exists ren_select on public.renewals;
create policy ren_select on public.renewals for select using (
  (select is_active()) and ((select sees_all()) or owner_id = any((select my_people())::uuid[])
    or lead_id in (select l.id from public.leads l where l.owner_id = any((select my_people())::uuid[]))
    or (import_batch is null and (select open_view()))
    or (import_batch is not null and not (select scoped()) and (select erp_public()))));

drop policy if exists ord_select on public.orders;
create policy ord_select on public.orders for select to authenticated using (
  (select sees_all()) or owner_id = any((select my_people())::uuid[]) or (select open_view()) or can_work_lead(lead_id));

-- payments follow their invoice (pay_select)
drop policy if exists inv_select on public.invoices;
create policy inv_select on public.invoices for select to authenticated using (
  (select sees_all()) or owner_id = any((select my_people())::uuid[]) or (select open_view()) or can_work_lead(lead_id));

drop policy if exists pi_select on public.proformas;
create policy pi_select on public.proformas for select to authenticated using (
  (select is_active()) and ((select sees_all()) or owner_id = any((select my_people())::uuid[]) or (select open_view())));

-- buying rates of a quotation: its owner, his team's Manager, Admin. (Was: any Manager, also of another team.)
create or replace function public.quote_mine(p_quote bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.quotations q where q.id = p_quote
                    and (public.sees_all() or q.owner_id = any(public.my_people())))
$$;
