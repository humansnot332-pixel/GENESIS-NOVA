-- 222 · the HR role has no sales pages, but could still read the free pool (leads / RFQs nobody holds, with their phone numbers)
-- through the search box. HR now sees only what is theirs, like every other sales record.
create or replace function public.pool_ok() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select role <> 'hr' from public.profiles where id = auth.uid()), false)
$$;
revoke all on function public.pool_ok() from public, anon;
grant execute on function public.pool_ok() to authenticated, service_role;
alter policy leads_select on public.leads using ((select is_active()) and ((select sees_all()) or (not (select scoped()) and (select pool_ok()))
  or (owner_id is null and (select pool_ok()) and ((select my_cats()) is null or category is null or category = any ((select my_cats())::text[])))
  or owner_id = any ((select my_people())::uuid[]) or id = any ((select my_line_leads())::bigint[])));
alter policy rfq_select on public.rfqs using ((select is_active()) and ((select sees_all()) or (not (select scoped()) and (select pool_ok()))
  or (owner_id is null and (select pool_ok()) and ((select my_cats()) is null or lead_cat(lead_id) is null or lead_cat(lead_id) = any ((select my_cats())::text[])))
  or owner_id = any ((select my_people())::uuid[])));
