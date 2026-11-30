-- =====================================================================
--  118 · Audit fixes (30 Nov 2026)
--   1. OpenStreetMap lead search: on 30 Nov 83 of 160 searches came back "server busy" and were dropped.
--      A busy / timed-out search is now sent again on the next tick (twice at most).
--      Patched inside the live osm_tick() (the live body differs a little from 018), so nothing else changes.
--   2. Security: ~35 functions could be called without logging in (anon). None of them leaked data
--      (anon can't read any table), but now only the 3 public ones stay open: quote_public (customer
--      quote page), public_branding (login page), tally_push (Tally connector, own key).
--      Signed-in users keep exactly the access they had.
--   3. tally_* helper functions get a fixed search_path (linter warning).
-- =====================================================================
alter table public.osm_jobs add column if not exists q text;
alter table public.osm_jobs add column if not exists tries int not null default 0;

do $mig$
declare src text; a text; b text;
begin
  select prosrc into src from pg_proc where oid = 'public.osm_tick(boolean, integer)'::regprocedure;
  if position('→ retry' in src) > 0 then return; end if;            -- already patched
  a := $a$    if r.status_code is distinct from 200 or r.content is null or left(r.content, 1) <> '{' then$a$;
  b := $b$    -- OpenStreetMap's server was busy / slow → the same search once more (twice at most) on the next tick
    if (r.status_code is null or r.status_code in (429, 502, 503, 504)) and coalesce(j.tries, 0) < 2 and j.q is not null then
      rid := net.http_get(url := 'https://overpass-api.de/api/interpreter', params := jsonb_build_object('data', j.q),
                          headers := '{"User-Agent":"GenesisCRM/1.0 (internal sales CRM; low volume)"}'::jsonb, timeout_milliseconds := 90000);
      insert into osm_jobs(req_id, city, industry, category, products, q, tries) values (rid, j.city, j.industry, j.category, j.products, j.q, coalesce(j.tries, 0) + 1);
      update osm_jobs set done = true, note = 'busy (HTTP ' || coalesce(r.status_code::text, '-') || ') → retry' where req_id = j.req_id;
      continue;
    end if;
$b$ || a;
  if position(a in src) = 0 then raise exception 'osm_tick: collect block not found'; end if;
  src := replace(src, a, b);
  a := $a$        insert into osm_jobs(req_id, city, industry, category, products)
        values (rid, c->>'city', c->>'industry', c->>'category', array(select jsonb_array_elements_text(c->'products')));$a$;
  b := $b$        insert into osm_jobs(req_id, city, industry, category, products, q)
        values (rid, c->>'city', c->>'industry', c->>'category', array(select jsonb_array_elements_text(c->'products')), q);$b$;
  if position(a in src) = 0 then raise exception 'osm_tick: send block not found'; end if;
  src := replace(src, a, b);
  execute 'create or replace function public.osm_tick(p_force boolean default false, p_send integer default 2) returns jsonb '
       || 'language plpgsql security definer set search_path = public, extensions as $f$' || src || '$f$';
end $mig$;
revoke execute on function public.osm_tick(boolean, int) from public, anon;
grant execute on function public.osm_tick(boolean, int) to authenticated, service_role;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure fn from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
              and has_function_privilege('anon', p.oid, 'execute')
              and p.proname not in ('quote_public', 'public_branding', 'tally_push') loop
    execute format('grant execute on function %s to authenticated, service_role', r.fn);
    execute format('revoke execute on function %s from public, anon', r.fn);
  end loop;
end $$;

alter function public.tally_xml(text) set search_path = public, pg_catalog;
alter function public.tally_txt(xml, text) set search_path = public, pg_catalog;
alter function public.tally_num(text) set search_path = public, pg_catalog;
alter function public.tally_date(text) set search_path = public, pg_catalog;
