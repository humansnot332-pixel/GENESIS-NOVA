-- =====================================================================
--  156 · Old ERP data — who sees it (owner: "ERP data sirf Employee ID mein dikh raha hai … privacy on
--        kiya tho naam ke according sabko unka unka data dikhna chahiye")
--   Bug 1: "Show the old ERP data to every employee" was ignored for anyone in a TEAM (scoped() is true
--          for team members), so only people without a team saw it.
--          Now: privacy switch OFF + ERP switch ON → every employee sees every ERP quotation / renewal.
--   Bug 2: with "Sirf apna data" (privacy) ON an employee saw an ERP quotation only when its customer
--          (lead) was in his name. ERP quotations have no owner; the maker's name is in note_internal
--          ("Banayi: <name> · …"). Now an employee also sees every ERP quotation made under his own
--          name (a team manager: under his team's names). Name match ignores case and extra spaces.
--   ERP switch OFF + privacy OFF → as before (Admin / Manager; a team sees its own customers' history).
-- =====================================================================

-- the ERP maker's name, normalised, kept on the row so the rule is a quick index lookup
create or replace function public.name_key(p text) returns text
language sql immutable as $$
  select nullif(lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')), '')
$$;

-- a stored generated column: filled for the 18k ERP rows without an UPDATE (no audit rows, updated_at untouched)
alter table public.quotations add column if not exists erp_by text generated always as
  (case when import_batch is not null then public.name_key(substring(note_internal from 'Banayi:\s*([^·]+)')) end) stored;
create index if not exists quotations_erp_by_idx on public.quotations(erp_by) where erp_by is not null;

-- my name (a team manager: the names of everyone in his team)
create or replace function public.my_name_keys() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(public.name_key(p.full_name)) filter (where public.name_key(p.full_name) is not null), '{}')
    from public.profiles p where p.id = any(public.my_people())
$$;
revoke all on function public.my_name_keys() from public, anon;
grant execute on function public.my_name_keys() to authenticated;

-- quotations
drop policy if exists q_select on public.quotations;
create policy q_select on public.quotations for select using (
  (select is_active()) and ((select sees_all()) or owner_id = any((select my_people())::uuid[])
    or (import_batch is not null and (
      case when (select own_only()) then
             erp_by = any((select my_name_keys())::text[])
             or lead_id in (select l.id from public.leads l where l.owner_id = any((select my_people())::uuid[]))
           when (select erp_public()) then true
           when (select my_team()) is not null then
             lead_id in (select l.id from public.leads l where l.owner_id = any((select my_people())::uuid[]))
           else false end))));

-- renewals: the ERP switch now works for team members too (privacy ON → own / own customers only, as before)
drop policy if exists ren_select on public.renewals;
create policy ren_select on public.renewals for select using (
  (select is_active()) and ((select sees_all()) or owner_id = any((select my_people())::uuid[])
    or lead_id in (select l.id from public.leads l where l.owner_id = any((select my_people())::uuid[]))
    or (import_batch is not null and not (select own_only()) and (select erp_public()))));
