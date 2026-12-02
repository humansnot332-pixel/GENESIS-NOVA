-- =====================================================================
--  119 · Overture Maps leads (free open data: Meta / Microsoft / Foursquare business places)
--   · overture_queue: businesses picked from the Overture "places" release (Mumbai · Thane · Navi Mumbai
--     first) — already filtered (no chains / ATMs / branches / low confidence) and mapped to the CRM's
--     own industries → category + products. Filled by overture_load() (one-time key) from a script.
--   · overture_drip() (every 20 min, 9:00–19:00 IST, Mon–Sat): feeds the next batch into lead_candidates,
--     mixing the categories, so that about settings.overture.per_day (200) new leads arrive a day.
--     The existing website check (cand_tick) verifies each one before it becomes a lead.
--   · cand_tick: Overture leads have their own daily count (they don't use up OpenStreetMap's), and the
--     lead note says "🌍 Overture Maps".
--   Data © Overture Maps Foundation contributors (CDLA-Permissive-2.0 / Apache-2.0).
-- =====================================================================
create table if not exists public.overture_queue (
  id         text primary key,                 -- Overture place id
  release    text not null,
  name       text not null,
  type       text,                             -- Overture taxonomy primary
  industry   text,
  category   text,
  products   text[] not null default '{}',
  phone      text,
  email      text,
  website    text,
  address    text,
  area       text,
  city       text,
  pincode    text,
  conf       real,
  status     text not null default 'queued' check (status in ('queued', 'sent', 'skipped')),
  note       text,
  sent_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists overture_queue_next on public.overture_queue(category, conf desc) where status = 'queued';
alter table public.overture_queue enable row level security;            -- no policies: only through the functions below
revoke all on public.overture_queue from anon, authenticated;

create table if not exists public.overture_loader (id smallint primary key default 1 check (id = 1), key_hash text, expires_at timestamptz);
alter table public.overture_loader enable row level security;
revoke all on public.overture_loader from anon, authenticated;

insert into public.settings(key, value, updated_at)
values ('overture', '{"enabled": true, "per_day": 200, "areas": ["Mumbai · Thane · Navi Mumbai"]}', now()) on conflict (key) do nothing;

-- the loader script calls this with a one-time key (only its SHA-256 is stored; it expires)
create or replace function public.overture_load(p_key text, p_release text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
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
  return jsonb_build_object('ok', true, 'inserted', n);
end $$;
revoke all on function public.overture_load(text, text, jsonb) from public;
grant execute on function public.overture_load(text, text, jsonb) to anon, authenticated;

-- next batch → the website check; about per_day leads a day, categories mixed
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
    select q.id, q.phone, q.name from overture_queue q where q.status = 'queued' and q.website ~* '^https?://'
     order by row_number() over (partition by q.category order by q.conf desc nulls last, q.id), q.conf desc nulls last
     limit want * 2
  ), d as (
    update overture_queue q set status = 'skipped', note = 'pehle se CRM mein', sent_at = now()
      from nxt where q.id = nxt.id and (exists (select 1 from leads l where l.phone_norm = public.phone10(nxt.phone))
                                        or exists (select 1 from leads l where length(public.norm_company(nxt.name)) >= 4 and public.norm_company(l.company) = public.norm_company(nxt.name)))
    returning 1
  ) select count(*) into dup from d;
  with pick as (
    select q.* from overture_queue q where q.status = 'queued' and q.website ~* '^https?://'
     order by row_number() over (partition by q.category order by q.conf desc nulls last, q.id), q.conf desc nulls last
     limit want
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

-- the Automation card
create or replace function public.overture_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_manager() then null else jsonb_build_object(
    'cfg', coalesce((select value from settings where key = 'overture'), '{}'),
    'release', (select max(release) from overture_queue),
    'queued', (select count(*) from overture_queue where status = 'queued'),
    'queued_web', (select count(*) from overture_queue where status = 'queued' and website ~* '^https?://'),
    'sent', (select count(*) from overture_queue where status = 'sent'),
    'skipped', (select count(*) from overture_queue where status = 'skipped'),
    'by_cat', coalesce((select jsonb_object_agg(category, n) from (select category, count(*) n from overture_queue where status = 'queued' group by 1) x), '{}'),
    'today', (select count(*) from leads where source = 'overture' and (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
    'total', (select count(*) from leads where source = 'overture'),
    'checking', (select count(*) from lead_candidates where source = 'overture' and stage in ('new', 'fetching', 'ready')),
    'rejected', (select count(*) from lead_candidates where source = 'overture' and stage = 'rejected')) end
$$;
revoke all on function public.overture_status() from public, anon;
grant execute on function public.overture_status() to authenticated;

-- cand_tick: Overture leads have their own daily count + note (patched inside the live function)
do $mig$
declare src text; a text; b text;
begin
  select prosrc into src from pg_proc where oid = 'public.cand_tick(integer)'::regprocedure;
  if position('today_ov' in src) > 0 then return; end if;
  a := $a$lid bigint; why text; p10 text; got text[];$a$;
  if position(a in src) = 0 then raise exception 'cand_tick: declare not found'; end if;
  src := replace(src, a, a || $b$ today_ov int; target_ov int;$b$);
  a := $a$  select count(*) into today from leads where source in ('osm', 'google_places') and (created_at at time zone 'Asia/Kolkata')::date = ist::date;$a$;
  if position(a in src) = 0 then raise exception 'cand_tick: today count not found'; end if;
  src := replace(src, a, a || $b$
  select count(*) into today_ov from leads where source = 'overture' and (created_at at time zone 'Asia/Kolkata')::date = ist::date;
  target_ov := least(1000, greatest(0, coalesce((select (value->>'per_day')::int from settings where key = 'overture'), 200)));$b$);
  a := $a$    exit when today >= target;$a$;
  if position(a in src) = 0 then raise exception 'cand_tick: exit not found'; end if;
  src := replace(src, a, $b$    continue when (c.source = 'overture' and today_ov >= target_ov) or (c.source <> 'overture' and today >= target);$b$);
  a := $a$case when c.source = 'osm' then '🗺 OpenStreetMap (' || coalesce(c.city, '') || ')' else '📍 Google Maps' end$a$;
  if position(a in src) = 0 then raise exception 'cand_tick: note not found'; end if;
  src := replace(src, a, $b$case when c.source = 'osm' then '🗺 OpenStreetMap (' || coalesce(c.city, '') || ')' when c.source = 'overture' then '🌍 Overture Maps (' || coalesce(c.city, '') || ') · ' || coalesce(c.industry, '') else '📍 Google Maps' end$b$);
  a := $a$    today := today + 1; added := added + 1;$a$;
  if position(a in src) = 0 then raise exception 'cand_tick: counter not found'; end if;
  src := replace(src, a, $b$    if c.source = 'overture' then today_ov := today_ov + 1; else today := today + 1; end if; added := added + 1;$b$);
  execute 'create or replace function public.cand_tick(p_send integer default 8) returns jsonb language plpgsql security definer set search_path = public, extensions as $f$' || src || '$f$';
end $mig$;
revoke execute on function public.cand_tick(integer) from public, anon;
grant execute on function public.cand_tick(integer) to authenticated, service_role;

do $$ begin perform cron.unschedule('crm-overture') where exists (select 1 from cron.job where jobname = 'crm-overture'); end $$;
select cron.schedule('crm-overture', '*/20 3-13 * * 1-6', $$ select public.overture_drip(); $$);     -- 8:30–19:30 IST, Mon–Sat

-- the website check opens 16 sites every 3 min (was 8) so ~200 Overture leads a day fit next to OpenStreetMap
select cron.alter_job((select jobid from cron.job where jobname = 'crm-verify-leads'), command := ' select public.cand_tick(16); ');
