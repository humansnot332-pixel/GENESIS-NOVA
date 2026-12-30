-- 232 · slow pages: Orders, Automation (Watchtower #15, #16)
-- What was seen on live: a table that nobody read for a while took 3.9 s for its first read and 0.02-0.2 s right after
-- (the server's memory is small, so pages that rest are moved out). So a page is slow when it touches a lot of resting data, or
-- when it wakes many database connections at once. Both are cut here:
--   overture_status() read the 80,000-row queue six times (it even hit the 8 s limit) -> the counts are kept ready
--   lead_quality()    read every checked company -> an index on (stage, updated_at)
--   Orders page       4 requests, the last one waiting for the first three -> one: orders_page(); and its row rule ran a function per row

-- 1 · numbers kept ready (private: only the functions below read it; not in the backup, it can always be worked out again)
create table if not exists public.ops_cache (key text primary key, value jsonb not null, at timestamptz not null default now());
alter table public.ops_cache enable row level security;
revoke all on public.ops_cache from anon, authenticated;

create or replace function public.overture_counts() returns jsonb
language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object(
    'release',    max(g.rel),
    'queued',     coalesce(sum(g.n) filter (where g.status = 'queued'), 0),
    'queued_web', coalesce(sum(g.w), 0),
    'sent',       coalesce(sum(g.n) filter (where g.status = 'sent'), 0),
    'skipped',    coalesce(sum(g.n) filter (where g.status = 'skipped'), 0),
    'by_cat',     coalesce(jsonb_object_agg(g.category, g.n) filter (where g.status = 'queued' and g.category is not null), '{}'),
    'total',      (select count(*) from leads where source = 'overture'),
    'rejected',   (select count(*) from lead_candidates where source = 'overture' and stage = 'rejected'))
  from (select status, category, count(*) n, max(release) rel,
               count(*) filter (where status = 'queued' and website ~* '^https?://') w
          from overture_queue group by 1, 2) g
$function$;
revoke all on function public.overture_counts() from public, anon, authenticated;

create or replace function public.overture_counts_save() returns void
language sql security definer set search_path to 'public' as $function$
  insert into ops_cache(key, value, at) values ('overture', public.overture_counts(), now())
  on conflict (key) do update set value = excluded.value, at = excluded.at
$function$;
revoke all on function public.overture_counts_save() from public, anon, authenticated;

create or replace function public.overture_status() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare c jsonb; c_at timestamptz; day0 timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
begin
  if not public.is_manager() then return null; end if;
  select value, at into c, c_at from ops_cache where key = 'overture';
  if c is null then c := public.overture_counts(); c_at := now(); end if;
  return c || jsonb_build_object(
    'cfg',      coalesce((select value from settings where key = 'overture'), '{}'),
    'today',    (select count(*) from leads where source = 'overture' and created_at >= day0 and created_at < day0 + interval '1 day'),
    'total',    (c->>'total')::bigint + (select count(*) from leads where source = 'overture' and created_at > c_at),
    'checking', (select count(*) from lead_candidates where source = 'overture' and stage in ('new', 'fetching', 'ready')));
end $function$;

-- 2 · checked companies by stage and date (also what cand_tick's clean-up looks for every 3 minutes)
create index if not exists lead_candidates_stage_at on public.lead_candidates (stage, updated_at desc);
drop index if exists public.lead_candidates_stage;

create or replace function public.lead_quality() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare w bigint; a bigint; s bigint; r bigint; rr jsonb; since timestamptz := now() - interval '7 days';
begin
  if not public.is_manager() then return null; end if;
  select count(*) into w from lead_candidates where stage in ('new', 'fetching', 'ready');
  select count(*), count(*) filter (where cardinality(found_on_site) > 0) into a, s from lead_candidates where stage = 'added' and updated_at > since;
  select count(*) into r from lead_candidates where stage = 'rejected' and updated_at > since;
  select jsonb_agg(jsonb_build_object('company', company, 'city', city, 'reason', reason) order by updated_at desc) into rr
    from (select company, city, reason, updated_at from lead_candidates where stage = 'rejected' order by updated_at desc limit 15) z;
  return jsonb_build_object('waiting', w, 'added_7d', a, 'rejected_7d', r, 'from_site_7d', s, 'recent_rejected', coalesce(rr, '[]'::jsonb));
end $function$;

-- 3 · the Orders page in one request. Runs with the caller's own rights: the same rows as before (row level security)
create or replace function public.orders_page(p_from date default null, p_to date default null) returns jsonb
language sql stable set search_path to 'public' as $function$
  with t as (select p_from::timestamp at time zone 'Asia/Kolkata' f, (p_to + 1)::timestamp at time zone 'Asia/Kolkata' e),
  inv as materialized (
    select * from invoice_balances where (p_from is null or invoice_date >= p_from) and (p_to is null or invoice_date <= p_to)
     order by invoice_date desc, id desc limit 2000),
  ord as materialized (
    select o.* from orders o, t where (t.f is null or o.created_at >= t.f) and (t.e is null or o.created_at < t.e)
     order by o.created_at desc, o.id desc limit 1000),
  pay as (
    select amount from payments where (p_from is null or paid_on >= p_from) and (p_to is null or paid_on <= p_to) limit 5000)
  select jsonb_build_object(
    'inv',   coalesce((select jsonb_agg(to_jsonb(inv) order by inv.invoice_date desc, inv.id desc) from inv), '[]'::jsonb),
    'ord',   coalesce((select jsonb_agg(to_jsonb(ord) order by ord.created_at desc, ord.id desc) from ord), '[]'::jsonb),
    'pay',   (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from pay),
    'leads', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'company', l.company)) from leads l
                        where l.id in (select lead_id from inv union select lead_id from ord)), '[]'::jsonb))
$function$;
revoke all on function public.orders_page(date, date) from public, anon;
grant execute on function public.orders_page(date, date) to authenticated, service_role;

-- 4 · orders / invoices "who sees it": the same rule as before (all / mine or my team's / privacy off / my lead / my line of a lead), but
-- the lead part no longer calls can_work_lead() for every single row (~1 ms each: 400 orders + 270 invoices took 0.6-1.1 s for staff)
alter policy ord_select on public.orders using (
  (select sees_all()) or owner_id = any((select my_people())::uuid[]) or (select open_view())
  or lead_id = any((select my_line_leads())::bigint[])
  or exists (select 1 from public.leads l where l.id = orders.lead_id and l.owner_id = any((select my_people())::uuid[])));
alter policy inv_select on public.invoices using (
  (select sees_all()) or owner_id = any((select my_people())::uuid[]) or (select open_view())
  or lead_id = any((select my_line_leads())::bigint[])
  or exists (select 1 from public.leads l where l.id = invoices.lead_id and l.owner_id = any((select my_people())::uuid[])));

-- 5 · the queue changes only in overture_drip (every 20 min) and overture_load: save the counts there, while the table is in memory anyway
CREATE OR REPLACE FUNCTION public.overture_drip()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  want := least(60, greatest(0, (per_day - today) * 3 - inflight), 120 - inflight);
  if want <= 0 then return jsonb_build_object('today', today, 'per_day', per_day, 'inflight', inflight, 'sent', 0); end if;
  perform set_config('crm.sys', 'on', true);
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
  if sent + dup > 0 then perform public.overture_counts_save(); end if;
  perform set_config('crm.sys', 'off', true);
  return jsonb_build_object('today', today, 'per_day', per_day, 'inflight', inflight, 'sent', sent, 'skipped_dup', dup);
end $function$

;
CREATE OR REPLACE FUNCTION public.overture_load(p_key text, p_release text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare n int;
begin
  if not exists (select 1 from overture_loader where id = 1 and key_hash = encode(digest(coalesce(p_key, ''), 'sha256'), 'hex') and expires_at > now()) then
    raise exception 'loader key galat / expire' using errcode = '28000';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'max 1000 rows'; end if;
  insert into overture_queue(id, release, name, type, industry, category, products, phone, email, website, address, area, city, pincode, conf)
  select left(r->>'id', 64), left(p_release, 20), left(r->>'name', 200), left(r->>'type', 60), left(r->>'industry', 60), left(r->>'category', 40),
         coalesce(array(select left(jsonb_array_elements_text(r->'products'), 60)), '{}'),
         left(r->>'phone', 40), left(lower(r->>'email'), 200), left(r->>'website', 300), left(r->>'address', 500), left(r->>'area', 120),
         left(r->>'city', 80), left(r->>'pincode', 12), (r->>'conf')::real
    from jsonb_array_elements(p_rows) r
   where coalesce(r->>'id', '') <> '' and coalesce(r->>'name', '') <> ''
  on conflict (id) do nothing;
  get diagnostics n = row_count;
  delete from ops_cache where key = 'overture';   -- many small loads one after another: counted again at the next look / drip
  return jsonb_build_object('ok', true, 'inserted', n);
end $function$

;
select public.overture_counts_save();
