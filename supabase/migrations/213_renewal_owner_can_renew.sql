-- 213 · Whoever a renewal is assigned to can renew it
--   "Renewed" adds the next term as a new row, and ren_insert asked for the CUSTOMER to be theirs. An Admin assigns the
--   renewal, not the customer, so most owners got "no permission" on their own renewals (103 of 105 for one person).
--   Now it is also allowed when the person (or their team, for a team manager) holds an open renewal of that same customer
--   and the new term stays with them. The customer's owner does not change and nobody sees any new record.
create or replace function public.has_open_renewal(p_lead bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from renewals r where r.lead_id = p_lead and r.status in ('active', 'unconfirmed')
                  and r.owner_id = any(public.my_people()));
$$;
revoke all on function public.has_open_renewal(bigint) from public, anon;
grant execute on function public.has_open_renewal(bigint) to authenticated;

drop policy if exists ren_insert on public.renewals;
create policy ren_insert on public.renewals for insert to authenticated
  with check ((select public.is_active()) and (public.can_work_lead(lead_id)
    or (owner_id = any((select public.my_people())::uuid[]) and public.has_open_renewal(lead_id))));
