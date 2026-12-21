-- =====================================================================
--  205 · Overture leads: send chosen cities + category first ("boost")
--   settings.overture.boost = {"cities": [...], "category": "Design software", "share": 0.7}
--   · about `share` of every batch comes from the boosted rows (best confidence first),
--     the rest keeps the old mix (categories round-robin, best confidence first)
--   · when the boosted rows run out, everything goes back to the old mix by itself
--   · remove "boost" (or set share 0) to switch it off
-- =====================================================================
create or replace function public.overture_order(p_lim int) returns table(id text)
language sql stable security definer set search_path = public as $$
  with cfg as (select coalesce((select value->'boost' from settings where key = 'overture'), '{}') b),
  q as (
    select q.id, q.conf,
           coalesce((select array_agg(lower(x)) from cfg, jsonb_array_elements_text(cfg.b->'cities') x), '{}') @> array[lower(coalesce(q.city, ''))]
             and (coalesce(cfg.b->>'category', '') = '' or q.category = cfg.b->>'category') as hot,
           row_number() over (partition by q.category order by q.conf desc nulls last, q.id) rr
      from overture_queue q, cfg
     where q.status = 'queued' and q.website ~* '^https?://'
  ), s as (select least(0.95, greatest(0, coalesce((b->>'share')::numeric, 0))) share from cfg),
  r as (
    select q.id, q.hot,
           row_number() over (partition by q.hot order by case when q.hot then 0 else q.rr end, q.conf desc nulls last, q.id) n
      from q
  )
  select r.id from r, s
   order by case when r.hot and s.share > 0 then r.n / s.share else r.n / (1 - s.share) end, r.hot desc, r.id
   limit greatest(0, p_lim)
$$;
revoke all on function public.overture_order(int) from public, anon, authenticated;

create or replace function public.overture_drip() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb := coalesce((select value from settings where key = 'overture'), '{}');
  ist timestamp := now() at time zone 'Asia/Kolkata';
  per_day int; today int; inflight int; want int; sent int := 0; dup int := 0;
begin
  if auth.uid() is not null and not public.is_manager() then raise exception 'Permission denied'; end if;
  if coalesce((cfg->>'enabled')::boolean, true) is false then return jsonb_build_object('off', true); end if;
  per_day := least(1000, greatest(0, coalesce((cfg->>'per_day')::int, 200)));
  select count(*) into today from leads where source = 'overture' and (created_at at time zone 'Asia/Kolkata')::date = ist::date;
  select count(*) into inflight from lead_candidates where source = 'overture' and stage in ('new', 'fetching', 'ready');
  -- about 1 in 3 passes the website check → send ~3× what is still needed, never more than 120 waiting
  want := least(60, greatest(0, (per_day - today) * 3 - inflight), 120 - inflight);
  if want <= 0 then return jsonb_build_object('today', today, 'per_day', per_day, 'inflight', inflight, 'sent', 0); end if;
  perform set_config('crm.sys', 'on', true);
  -- already in the CRM (same phone / same company name) → skip, so the batch isn't wasted
  with nxt as (
    select q.id, q.phone, q.name from overture_queue q join public.overture_order(want * 2) o on o.id = q.id
  ), d as (
    update overture_queue q set status = 'skipped', note = 'pehle se CRM mein', sent_at = now()
      from nxt where q.id = nxt.id and (exists (select 1 from leads l where l.phone_norm = public.phone10(nxt.phone))
                                        or exists (select 1 from leads l where length(public.norm_company(nxt.name)) >= 4 and public.norm_company(l.company) = public.norm_company(nxt.name)))
    returning 1
  ) select count(*) into dup from d;
  with pick as (
    select q.* from overture_queue q join public.overture_order(want) o on o.id = q.id
  ), ins as (
    insert into lead_candidates(source, source_ref, company, phone, email, website, area, city, pincode, address, industry, category, products, stage)
    select 'overture', p.id, p.name, p.phone, p.email, p.website, p.area, p.city, p.pincode, p.address, p.industry, p.category, p.products, 'new' from pick p
    on conflict (source, source_ref) do nothing
    returning source_ref
  ), upd as (
    update overture_queue q set status = 'sent', sent_at = now() from pick where q.id = pick.id returning 1
  ) select count(*) into sent from upd;
  perform set_config('crm.sys', 'off', true);
  return jsonb_build_object('today', today, 'per_day', per_day, 'inflight', inflight, 'sent', sent, 'skipped_dup', dup);
end $$;
revoke all on function public.overture_drip() from public, anon;
grant execute on function public.overture_drip() to authenticated, service_role;

update public.settings
   set value = value || jsonb_build_object('boost', jsonb_build_object(
         'cities', jsonb_build_array('Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'New Delhi', 'Gurgaon'),
         'category', 'Design software', 'share', 0.7)),
       updated_at = now()
 where key = 'overture' and not (value ? 'boost');
