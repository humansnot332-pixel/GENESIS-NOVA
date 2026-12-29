-- 231 · the person whose order (or won quotation) it is can make its invoice.
-- Before: an invoice / order was accepted only from whoever holds the customer's lead. Most won customers came from the old
-- ERP and nobody holds them, so back office got "Aapko ye karne ki permission nahi hai" on the invoice of their own order.
-- Now: holding the lead, OR an order of mine for this customer, OR a won quotation of mine for this customer
-- (a team's Manager: of his team). The invoice's line in the customer's history is accepted the same way.
create or replace function public.can_bill_lead(p_lead bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_work_lead(p_lead)
      or exists (select 1 from public.orders o where o.lead_id = p_lead and o.status <> 'cancelled' and o.owner_id = any(public.my_people()))
      or exists (select 1 from public.quotations q where q.lead_id = p_lead and q.status = 'won' and q.owner_id = any(public.my_people()))
$$;
revoke all on function public.can_bill_lead(bigint) from public, anon;
grant execute on function public.can_bill_lead(bigint) to authenticated, service_role;

alter policy inv_insert on public.invoices with check ((select is_active()) and (lead_id is null or can_bill_lead(lead_id)));
alter policy ord_insert on public.orders with check ((select is_active()) and (lead_id is null or can_bill_lead(lead_id)));
alter policy act_insert on public.activities with check ((select is_active()) and (
  exists (select 1 from public.leads l where l.id = activities.lead_id
            and (l.owner_id = any((select my_people())::uuid[]) or (select sees_all())))
  or lead_id = any((select my_line_leads())::bigint[])
  or (kind = 'system' and can_bill_lead(lead_id))));
