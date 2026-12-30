-- 242 · speed: the same answers with less work (nothing changes for anybody's rights or for the daily numbers)
--  A. who-may-see-what helpers: worked out once per question instead of once per person / as nested functions
--  B. Overture lead order: reads the best few of each category from an index instead of sorting the whole queue
--  C. background jobs: indexes for "today's leads", and no work in the minutes when nothing is new
--  D. my_due(): what the ⏰ card needs, in one request instead of six
set local lock_timeout = '8s';

-- ---------------------------------------------------------------- A · helpers used by the row rules
create or replace function public.session_ok() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare s text := nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'session_id';
begin
  if s is null or s !~ '^[0-9a-fA-F-]{36}$' then return true; end if;
  return not exists (select 1 from login_log l where l.session_id = s::uuid and l.ended_at is not null);
end $f$;

create or replace function public.is_active() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid();
begin
  if u is null then return false; end if;
  return coalesce((select p.active from profiles p where p.id = u), false) and session_ok();
end $f$;

create or replace function public.my_role() returns public.user_role language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid(); r user_role;
begin
  if u is null then return null; end if;
  select p.role into r from profiles p where p.id = u and p.active;
  if r is null or not session_ok() then return null; end if;
  return r;
end $f$;

create or replace function public.is_admin() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid();
begin
  if u is null then return false; end if;
  return coalesce((select p.role = 'admin' from profiles p where p.id = u and p.active), false) and session_ok();
end $f$;

create or replace function public.is_manager() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid();
begin
  if u is null then return false; end if;
  return coalesce((select p.role in ('admin', 'manager') from profiles p where p.id = u and p.active), false) and session_ok();
end $f$;

create or replace function public.my_team() returns bigint language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid();
begin
  if u is null then return null; end if;
  return (select p.team_id from profiles p where p.id = u and p.active);
end $f$;

-- a manager who has a team (an Admin and a manager without a team see everything)
create or replace function public.team_mgr() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid();
begin
  if u is null then return false; end if;
  return coalesce((select p.role = 'manager' and p.team_id is not null from profiles p where p.id = u and p.active), false) and session_ok();
end $f$;

create or replace function public.sees_all() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid();
begin
  if u is null then return false; end if;
  return coalesce((select p.role = 'admin' or (p.role = 'manager' and p.team_id is null) from profiles p where p.id = u and p.active), false) and session_ok();
end $f$;

create or replace function public.my_people() returns uuid[] language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid(); t bigint;
begin
  if not session_ok() then return '{}'::uuid[]; end if;
  if u is not null then select p.team_id into t from profiles p where p.id = u and p.active and p.role = 'manager'; end if;
  if t is null then return array[u]; end if;
  return coalesce((select array_agg(p.id) from profiles p where p.team_id = t), '{}') || u;
end $f$;

create or replace function public.my_name_keys() returns text[] language plpgsql stable security definer set search_path to 'public' as $f$
declare mine uuid[] := my_people();
begin
  return (select coalesce(array_agg(k) filter (where k is not null), '{}') from (select name_key(p.full_name) k from profiles p where p.id = any(mine)) x);
end $f$;

create or replace function public.other_staff_keys() returns text[] language plpgsql stable security definer set search_path to 'public' as $f$
declare mine uuid[] := my_people(); mk text[];
begin
  select coalesce(array_agg(k) filter (where k is not null), '{}') into mk from (select name_key(p.full_name) k from profiles p where p.id = any(mine)) x;
  return (select coalesce(array_agg(distinct k) filter (where k is not null), '{}')
            from (select name_key(p.full_name) k from profiles p where p.active and not (p.id = any(mine))) x where k <> all(mk));
end $f$;

create or replace function public.own_only() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
begin return coalesce((select (s.value->>'own_only')::boolean from settings s where s.key = 'privacy'), false); end $f$;

create or replace function public.erp_public() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
begin return coalesce((select (s.value->>'public')::boolean from settings s where s.key = 'erp_access'), false); end $f$;

create or replace function public.pool_ok() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare u uuid := auth.uid();
begin
  if u is null then return false; end if;
  return coalesce((select p.role <> 'hr' from profiles p where p.id = u), false);
end $f$;

create or replace function public.scoped() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
begin return own_only() or not pool_ok(); end $f$;

create or replace function public.open_view() returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
begin return is_active() and not scoped(); end $f$;

create or replace function public.my_cats() returns text[] language plpgsql stable security definer set search_path to 'public' as $f$
declare t bigint;
begin
  if is_admin() then return null; end if;
  t := my_team();
  if t is null then return null; end if;
  return (select nullif(x.categories, '{}') from teams x where x.id = t);
end $f$;

create or replace function public.my_line_leads() returns bigint[] language plpgsql stable security definer set search_path to 'public' as $f$
declare mine uuid[] := my_people();
begin
  return (select coalesce(array_agg(distinct l.lead_id), '{}') from lead_lines l where l.owner_id = any(mine) and l.lock_until > now());
end $f$;

-- ---------------------------------------------------------------- B · Overture queue: best first, from an index
create index if not exists overture_queue_best on public.overture_queue (category, conf desc nulls last, id) include (city) where status = 'queued' and website ~* '^https?://';
drop index if exists public.overture_queue_next;      -- only the old way of ordering used it

create or replace function public.overture_order(p_lim integer) returns table(id text) language plpgsql stable security definer set search_path to 'public' as $f$
declare b jsonb := coalesce((select s.value->'boost' from settings s where s.key = 'overture'), '{}');
        share numeric := least(0.95, greatest(0, coalesce((b->>'share')::numeric, 0)));
        cts text[] := coalesce((select array_agg(lower(x)) from jsonb_array_elements_text(b->'cities') x), '{}');
        bcat text := coalesce(b->>'category', ''); lim int := greatest(0, p_lim);
begin
  if lim = 0 then return; end if;
  return query
  with recursive cats as (            -- the categories, hopping through the index
    (select q.category c from overture_queue q where q.status = 'queued' and q.website ~* '^https?://' and q.category is not null order by q.category limit 1)
    union all
    select (select q.category from overture_queue q where q.status = 'queued' and q.website ~* '^https?://' and q.category > cats.c order by q.category limit 1) from cats where cats.c is not null
  ), cl as (select c from cats where c is not null),
  -- not boosted: one of each category in turn, best first; rr = its place in the category (boosted ones count too)
  cold as (
    select x.id, x.conf, x.rr from cl cross join lateral (
      select z.* from (select q.id, q.conf, lower(coalesce(q.city, '')) = any(cts) and (bcat = '' or q.category = bcat) hot,
                              row_number() over (order by q.conf desc nulls last, q.id) rr
                         from overture_queue q where q.status = 'queued' and q.website ~* '^https?://' and q.category = cl.c) z
       where not coalesce(z.hot, false) order by z.conf desc nulls last, z.id limit lim) x
    union all
    select x.id, x.conf, x.rr from (
      select z.* from (select q.id, q.conf, lower(coalesce(q.city, '')) = any(cts) and bcat = '' hot, row_number() over (order by q.conf desc nulls last, q.id) rr
                         from overture_queue q where q.status = 'queued' and q.website ~* '^https?://' and q.category is null) z
       where not z.hot order by z.conf desc nulls last, z.id limit lim) x
  ),
  hot as (
    select x.id, x.conf from cl cross join lateral (
      select q.id, q.conf from overture_queue q
       where cardinality(cts) > 0 and (bcat = '' or cl.c = bcat) and q.status = 'queued' and q.website ~* '^https?://' and q.category = cl.c and lower(coalesce(q.city, '')) = any(cts)
       order by q.conf desc nulls last, q.id limit lim) x
    union all
    select x.id, x.conf from (
      select q.id, q.conf from overture_queue q
       where cardinality(cts) > 0 and bcat = '' and q.status = 'queued' and q.website ~* '^https?://' and q.category is null and lower(coalesce(q.city, '')) = any(cts)
       order by q.conf desc nulls last, q.id limit lim) x
  ),
  r as (
    (select c.id, false h, row_number() over (order by c.rr, c.conf desc nulls last, c.id) n from cold c)
    union all
    (select t.id, true, row_number() over (order by t.conf desc nulls last, t.id) from hot t)
  )
  select r.id from r order by case when r.h and share > 0 then r.n / share else r.n / (1 - share) end, r.h desc, r.id limit lim;
end $f$;

-- the numbers on the Overture card: counted in full once a day, in between only what the drip moved
create or replace function public.overture_counts_save() returns void language sql security definer set search_path to 'public' as $f$
  insert into ops_cache(key, value, at) values ('overture', public.overture_counts() || jsonb_build_object('full_on', (now() at time zone 'Asia/Kolkata')::date), now())
  on conflict (key) do update set value = excluded.value, at = excluded.at
$f$;
create or replace function public.overture_counts_moved(p_sent text[], p_dup text[]) returns void language plpgsql security definer set search_path to 'public' as $f$
declare c jsonb; n int := cardinality(p_sent) + cardinality(p_dup);
begin
  select value into c from ops_cache where key = 'overture' for update;
  if c is null or c->>'full_on' is distinct from (now() at time zone 'Asia/Kolkata')::date::text then perform public.overture_counts_save(); return; end if;
  update ops_cache set at = now(), value = c || jsonb_build_object(
    'queued', (c->>'queued')::bigint - n, 'queued_web', (c->>'queued_web')::bigint - n,
    'sent', (c->>'sent')::bigint + cardinality(p_sent), 'skipped', (c->>'skipped')::bigint + cardinality(p_dup),
    'by_cat', coalesce((select jsonb_object_agg(k, v) from (
        select e.key k, e.value::bigint - (select count(*) from unnest(p_sent || p_dup) x where x = e.key) v from jsonb_each_text(c->'by_cat') e) y where v > 0), '{}'),
    'total', (select count(*) from leads where source = 'overture'),
    'rejected', (select count(*) from lead_candidates where source = 'overture' and stage = 'rejected'))
   where key = 'overture';
end $f$;
revoke all on function public.overture_counts_moved(text[], text[]) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.overture_drip()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  cfg jsonb := coalesce((select value from settings where key = 'overture'), '{}');
  per_day int; today int; inflight int; want int; sent text[]; dup text[]; day0 timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
begin
  if auth.uid() is not null and not public.is_manager() then raise exception 'Permission denied'; end if;
  if coalesce((cfg->>'enabled')::boolean, true) is false then return jsonb_build_object('off', true); end if;
  per_day := least(1000, greatest(0, coalesce((cfg->>'per_day')::int, 200)));
  select count(*) into today from leads where source = 'overture' and created_at >= day0 and created_at < day0 + interval '1 day';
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
    returning q.category
  ) select coalesce(array_agg(category), '{}') into dup from d;
  with pick as (
    select q.* from overture_queue q join public.overture_order(want) o on o.id = q.id
  ), ins as (
    insert into lead_candidates(source, source_ref, company, phone, email, website, area, city, pincode, address, industry, category, products, stage)
    select 'overture', p.id, p.name, p.phone, p.email, p.website, p.area, p.city, p.pincode, p.address, p.industry, p.category, p.products, 'new' from pick p
    on conflict (source, source_ref) do nothing
    returning source_ref
  ), upd as (
    update overture_queue q set status = 'sent', sent_at = now() from pick where q.id = pick.id returning q.category
  ) select coalesce(array_agg(category), '{}') into sent from upd;
  if cardinality(sent) + cardinality(dup) > 0 then perform public.overture_counts_moved(sent, dup); end if;
  perform set_config('crm.sys', 'off', true);
  return jsonb_build_object('today', today, 'per_day', per_day, 'inflight', inflight, 'sent', cardinality(sent), 'skipped_dup', cardinality(dup));
end $function$;

-- ---------------------------------------------------------------- C · background jobs
create index if not exists leads_source_day_idx on public.leads (source, created_at);
create index if not exists osm_jobs_open_idx on public.osm_jobs (req_id) where not done;
alter table public.ops_state add column if not exists full_at timestamptz;

CREATE OR REPLACE FUNCTION public.cand_tick(p_send integer DEFAULT 8)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  c lead_candidates; r record; x jsonb; nxt text; added int := 0; rej int := 0; sent int := 0;
  cfg jsonb; target int; today int; ist timestamp := now() at time zone 'Asia/Kolkata'; lid bigint; why text; p10 text; got text[]; today_ov int; target_ov int;
  day0 timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
  ua jsonb := '{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36","Accept":"text/html,application/xhtml+xml","Accept-Language":"en-IN,en;q=0.9"}';
begin
  if auth.uid() is not null and not public.is_manager() then raise exception 'Permission denied'; end if;
  perform set_config('crm.sys', 'on', true);
  select value into cfg from settings where key = 'ingest';
  target := least(300, greatest(1, coalesce((cfg->>'max_new_leads_per_run')::int, 60)));

  for c in select * from lead_candidates where stage = 'fetching' order by id loop
  begin
    select status_code, public.safe_text(content) as content, headers into r from net._http_response where id = c.req_id;
    if not found then
      if c.updated_at < now() - interval '4 minutes' then update lead_candidates set stage = 'ready', updated_at = now() where id = c.id; end if;
      continue;
    end if;
    nxt := null;
    if r.status_code between 300 and 399 and coalesce(r.headers->>'Location', r.headers->>'location') is not null then
      nxt := coalesce(r.headers->>'Location', r.headers->>'location');
      if nxt !~* '^https?://' then nxt := public.site_root(c.website) || case when nxt like '/%' then nxt else '/' || nxt end; end if;
    elsif r.status_code between 200 and 299 and r.content is not null and length(r.content) > 200 then
      x := public.site_extract(r.content, c.website);
      got := '{}';
      if not public.email_ok(c.email) and x ? 'email' then got := got || 'email'::text; end if;
      if public.phone10(c.phone) is null and x ? 'phone' then got := got || 'phone'::text; end if;
      update lead_candidates set
        site_ok = true,
        name_ok = name_ok or public.name_on_site(r.content, c.company, c.website),
        email = case when 'email' = any(got) then x->>'email' else email end,
        email_seen = email_seen or 'email' = any(got)
                     or (public.email_ok(email) and position(lower(email) in lower(replace(replace(r.content, '&#64;', '@'), '%40', '@'))) > 0),
        phone = case when 'phone' = any(got) then x->>'phone' else phone end,
        contact_url = coalesce(contact_url, x->>'contact'),
        found_on_site = found_on_site || got
      where id = c.id returning * into c;
    end if;
    if nxt is null and c.site_ok and (not public.email_ok(c.email) or public.phone10(c.phone) is null or not c.name_ok
                                      or not (public.email_matches_site(c.email, c.website) or c.email_seen)) then
      nxt := case when c.contact_url is not null and not (c.contact_url = any(c.fetched)) then c.contact_url
                  when not ((public.site_root(c.website) || '/contact-us') = any(c.fetched)) then public.site_root(c.website) || '/contact-us'
                  when not ((public.site_root(c.website) || '/contact') = any(c.fetched)) then public.site_root(c.website) || '/contact' end;
    end if;
    if nxt is not null and c.tries < 4 and sent < p_send * 2 then
      update lead_candidates set req_id = net.http_get(url := nxt, headers := ua, timeout_milliseconds := 15000),
             tries = tries + 1, fetched = fetched || nxt, stage = 'fetching', updated_at = now() where id = c.id;
      sent := sent + 1;
    else
      update lead_candidates set stage = 'ready', updated_at = now() where id = c.id;
    end if;
  exception when others then
    update lead_candidates set stage = 'ready', updated_at = now() where id = c.id;
  end;
  end loop;

  for c in select * from lead_candidates where stage = 'new' order by id limit 200 loop
    if coalesce(c.website, '') !~* '^https?://' or public.lead_missing(c.phone, c.email, c.website, c.address, c.pincode) && array['website', 'address'] then
      update lead_candidates set stage = 'rejected', updated_at = now(),
             reason = 'Adhura: ' || array_to_string(public.lead_missing(c.phone, c.email, c.website, c.address, c.pincode), ', ') || ' nahi' where id = c.id;
      rej := rej + 1;
    elsif sent < p_send then
      update lead_candidates set req_id = net.http_get(url := c.website, headers := ua, timeout_milliseconds := 15000),
             tries = 1, fetched = array[c.website], stage = 'fetching', updated_at = now() where id = c.id;
      sent := sent + 1;
    end if;
  end loop;

  select count(*) into today from leads where source in ('osm', 'google_places') and created_at >= day0 and created_at < day0 + interval '1 day';
  select count(*) into today_ov from leads where source = 'overture' and created_at >= day0 and created_at < day0 + interval '1 day';
  target_ov := least(1000, greatest(0, coalesce((select (value->>'per_day')::int from settings where key = 'overture'), 200)));
  for c in select * from lead_candidates where stage = 'ready' order by id loop
    why := public.cand_problem(c);
    if why is not null then
      update lead_candidates set stage = 'rejected', updated_at = now(), reason = why where id = c.id;
      rej := rej + 1; continue;
    end if;
    p10 := public.phone10(c.phone);
    if exists (select 1 from leads l where l.phone_norm = p10)
       or exists (select 1 from leads l where lower(l.email) = lower(c.email))
       or exists (select 1 from leads l where l.source = c.source and l.source_ref = c.source_ref)
       or exists (select 1 from leads l where length(public.norm_company(c.company)) >= 4 and public.norm_company(l.company) = public.norm_company(c.company)) then
      update lead_candidates set stage = 'rejected', updated_at = now(), reason = 'Pehle se CRM mein hai (duplicate)' where id = c.id;
      continue;
    end if;
    continue when (c.source = 'overture' and today_ov >= target_ov) or (c.source <> 'overture' and today >= target);
    perform set_config('crm.cand', 'on', true);
    insert into leads(company, phone, email, website, area, city, pincode, address, industry, category, products, source, source_ref, status, notes, score)
    values (c.company, '+91 ' || p10, lower(c.email), c.website, c.area, c.city, c.pincode, nullif(c.address, ''), c.industry,
            coalesce(c.category, 'IT Hardware'), c.products, c.source, c.source_ref, 'new',
            left(case when c.source = 'osm' then '🗺 OpenStreetMap (' || coalesce(c.city, '') || ')' when c.source = 'overture' then '🌍 Overture Maps (' || coalesce(c.city, '') || ') · ' || coalesce(c.industry, '') else '📍 Google Maps' end
                 || coalesce(E'\n📍 ' || nullif(c.address, ''), '')
                 || E'\n✔ Genuine check: website khuli · company naam website pe · email ' || case when public.email_matches_site(c.email, c.website) then 'company domain ka' else 'website pe likha' end
                 || case when cardinality(c.found_on_site) > 0 then E'\n🔎 ' || array_to_string(c.found_on_site, ' + ') || ' company website se mila' else '' end, 800),
            least(100, 50 + case when p10 ~ '^[6-9]' then 15 else 8 end + 10 + 10 + case when cardinality(c.products) > 0 then 5 else 0 end))
    on conflict do nothing
    returning id into lid;
    perform set_config('crm.cand', 'off', true);
    if lid is null then
      update lead_candidates set stage = 'rejected', updated_at = now(), reason = 'Pehle se CRM mein hai (duplicate)' where id = c.id;
      continue;
    end if;
    update lead_candidates set stage = 'added', lead_id = lid, updated_at = now() where id = c.id;
    if c.source = 'overture' then today_ov := today_ov + 1; else today := today + 1; end if; added := added + 1;
  end loop;

  if added > 0 then
    if coalesce(cfg->>'auto_assign', 'true') <> 'false' then perform public.auto_distribute(250); end if;
    insert into ingest_runs(trigger, status, finished_at, leads_added, rfqs_added, log)
    values ('verify', 'ok', now(), added, 0, to_jsonb(array['✔ ' || added || ' genuine leads add hue (website + naam + email check pass)', '✖ ' || rej || ' leads reject hue']));
    insert into announcements(body, expires_at) values ('✔ ' || added || ' naye genuine leads — website, naam aur email verify kiye hue', now() + interval '36 hours');
  end if;
  if extract(minute from now()) < 3 then delete from lead_candidates where stage in ('added', 'rejected') and updated_at < now() - interval '60 days'; end if;
  perform set_config('crm.sys', 'off', true);
  return jsonb_build_object('added', added, 'rejected', rej, 'opened_sites', sent, 'today', today, 'target', target);
end $function$;
CREATE OR REPLACE FUNCTION public.osm_tick(p_force boolean DEFAULT false, p_send integer DEFAULT 2)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  cfg jsonb; j osm_jobs; r record; n int; tot int := 0; sent int := 0; logs text[] := '{}';
  ist timestamp := now() at time zone 'Asia/Kolkata';
  today_added int; target int; combos int; cur int; c jsonb; box text; q text; rid bigint; forced boolean;
  day0 timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata'; cts text[]; bxs text[]; qrs jsonb[]; nc int;
begin
  if auth.uid() is not null and not public.is_manager() then raise exception 'Permission denied'; end if;
  perform set_config('crm.sys', 'on', true);
  select value into cfg from settings where key = 'ingest';
  target := least(300, greatest(1, coalesce((cfg->>'max_new_leads_per_run')::int, 60)));

  for j in select * from osm_jobs where not done order by req_id loop
    select status_code, content, error_msg into r from net._http_response where id = j.req_id;
    if not found then
      if j.created_at < now() - interval '15 minutes' then update osm_jobs set done = true, note = 'no response' where req_id = j.req_id; end if;
      continue;
    end if;
    -- OpenStreetMap's server was busy / slow → the same search once more (twice at most) on the next tick
    if (r.status_code is null or r.status_code in (429, 502, 503, 504)) and coalesce(j.tries, 0) < 2 and j.q is not null then
      rid := net.http_get(url := 'https://overpass-api.de/api/interpreter', params := jsonb_build_object('data', j.q),
                          headers := '{"User-Agent":"GenesisCRM/1.0 (internal sales CRM; low volume)"}'::jsonb, timeout_milliseconds := 90000);
      insert into osm_jobs(req_id, city, industry, category, products, q, tries) values (rid, j.city, j.industry, j.category, j.products, j.q, coalesce(j.tries, 0) + 1);
      update osm_jobs set done = true, note = 'busy (HTTP ' || coalesce(r.status_code::text, '-') || ') → retry' where req_id = j.req_id;
      continue;
    end if;
    if r.status_code is distinct from 200 or r.content is null or left(r.content, 1) <> '{' then
      update osm_jobs set done = true, note = 'HTTP ' || coalesce(r.status_code::text, '-') || coalesce(' ' || left(r.error_msg, 80), '') where req_id = j.req_id;
      logs := logs || ('OSM ' || j.industry || ' · ' || j.city || ': server busy (HTTP ' || coalesce(r.status_code::text, '-') || ')');
      continue;
    end if;
    with el as (
      select e->>'type' typ, e->>'id' oid, e->'tags' t from jsonb_array_elements(r.content::jsonb->'elements') e
    ), rows as (
      select distinct on (coalesce(nullif(right(regexp_replace(coalesce(ph, ''), '\D', '', 'g'), 10), ''), oid))
        left(t->>'name', 200) company, nullif(left(ph, 40), '') phone,
        case when em ~ '^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$' then left(em, 200) end email,
        nullif(left(case when web <> '' and web !~* '^https?://' then 'https://' || web else web end, 300), '') website,
        left(coalesce(public.ascii_or_null(t->>'addr:suburb'), public.ascii_or_null(t->>'addr:district'), public.ascii_or_null(t->>'addr:neighbourhood')), 120) area,
        left(coalesce(public.ascii_or_null(t->>'addr:city:en'), public.ascii_or_null(t->>'addr:city'), j.city), 80) city, left(t->>'addr:postcode', 10) pincode,
        left(coalesce(t->>'addr:full', concat_ws(', ', t->>'addr:housenumber', t->>'addr:street', t->>'addr:suburb', t->>'addr:city', t->>'addr:postcode')), 300) address,
        'osm-' || typ || '-' || oid ref
      from (select typ, oid, t,
              trim(split_part(regexp_replace(coalesce(t->>'phone', t->>'contact:phone', t->>'contact:mobile', t->>'mobile', ''), '[;,/]', ';', 'g'), ';', 1)) ph,
              trim(split_part(replace(coalesce(t->>'email', t->>'contact:email', ''), ',', ';'), ';', 1)) em,
              trim(split_part(regexp_replace(coalesce(t->>'website', t->>'contact:website', ''), '[;\s]', ';', 'g'), ';', 1)) web
            from el where t ? 'name') x
      where web <> ''
    ), fresh as (
      select * from rows w
      where not exists (select 1 from leads l where l.source = 'osm' and l.source_ref = w.ref)
        and not exists (select 1 from leads l where l.phone_norm = nullif(right(regexp_replace(coalesce(w.phone, ''), '\D', '', 'g'), 10), ''))
        and not exists (select 1 from leads l where length(public.norm_company(w.company)) >= 4 and public.norm_company(l.company) = public.norm_company(w.company))
        and not exists (select 1 from lead_candidates lc where lc.source = 'osm' and lc.source_ref = w.ref)
      order by (w.phone is not null) desc, (w.email is not null) desc
      limit 300
    ), ins as (
      insert into leads(company, phone, email, website, area, city, pincode, address, industry, category, products, source, source_ref, status, notes, score)
      select company, phone, email, website, area, city, pincode, nullif(address, ''), j.industry, coalesce(j.category, 'IT Hardware'), j.products,
             'osm', ref, 'new', left('🗺 OpenStreetMap (' || j.city || ')' || coalesce(E'\n📍 ' || nullif(address, ''), ''), 600),
             least(100, 30 + case when right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10) ~ '^[6-9]' then 15 when phone is not null then 8 else 0 end
                        + case when email is not null then 10 else 0 end + case when website is not null then 10 else 0 end
                        + case when cardinality(j.products) > 0 then 5 else 0 end)
      from fresh
      on conflict do nothing
      returning 1
    )
    select count(*) into n from ins;
    update osm_jobs set done = true, added = n, found = coalesce(jsonb_array_length(r.content::jsonb->'elements'), 0) where req_id = j.req_id;
    tot := tot + n;
    logs := logs || ('OSM ' || j.industry || ' · ' || j.city || ': +' || n || ' poore leads (baaki verify ho rahe hain)');
  end loop;

  forced := p_force or coalesce((cfg->>'osm_force_until')::timestamptz > now(), false);
  if p_force then cfg := jsonb_set(cfg, '{osm_force_until}', to_jsonb(now() + interval '30 minutes')); end if;
  select count(*) into today_added from leads where source = 'osm' and created_at >= day0 and created_at < day0 + interval '1 day';
  if coalesce(cfg->'sources'->>'osm', 'true') <> 'false'
     and (forced or (coalesce((cfg->>'enabled')::boolean, false) and (cfg->'days') @> to_jsonb(extract(dow from ist)::int) and extract(hour from ist) between 9 and 19))
     and today_added < target
     and (select count(*) from lead_candidates where stage in ('new', 'fetching', 'ready')) < 150
     and not exists (select 1 from osm_jobs where not done and created_at > now() - interval '15 minutes' having count(*) >= 2) then
    -- every known city × every business type OpenStreetMap has a tag for: one type through all the cities, then the next type
    -- (same order as before, but each city and each type is worked out once, not once per combination)
    select coalesce(array_agg(x.ci order by x.o), '{}'), coalesce(array_agg(x.box order by x.o), '{}') into cts, bxs
      from (select ci, o, public.osm_city_box(ci) box from jsonb_array_elements_text(coalesce(cfg->'cities', '[]')) with ordinality z(ci, o)) x where x.box is not null;
    select coalesce(array_agg(jsonb_build_object('industry', x.qq->>'industry', 'category', x.qq->>'category', 'products', coalesce(x.qq->'products', '[]'), 'tags', to_jsonb(x.tags)) order by x.o), '{}') into qrs
      from (select qq, o, public.osm_tags((qq->>'q') || ' ' || coalesce(qq->>'industry', '')) tags from jsonb_array_elements(coalesce(cfg->'queries', '[]')) with ordinality z(qq, o)) x
     where cardinality(x.tags) > 0;
    nc := cardinality(cts); combos := nc * cardinality(qrs);
    cur := coalesce((cfg->>'osm_cursor')::int, 0);
    if combos > 0 then
      for i in 1 .. least(p_send, combos) loop
        n := cur % combos;
        c := qrs[n / nc + 1] || jsonb_build_object('city', cts[n % nc + 1]);
        cur := cur + 1;
        box := bxs[n % nc + 1];
        select '[out:json][timeout:60];(' || string_agg('nwr[' || t || ']["name"](' || box || ');', '') || ');out tags 3000;'
          into q from jsonb_array_elements_text(c->'tags') t;
        rid := net.http_get(url := 'https://overpass-api.de/api/interpreter', params := jsonb_build_object('data', q),
                            headers := '{"User-Agent":"GenesisCRM/1.0 (internal sales CRM; low volume)"}'::jsonb, timeout_milliseconds := 90000);
        insert into osm_jobs(req_id, city, industry, category, products, q)
        values (rid, c->>'city', c->>'industry', c->>'category', array(select jsonb_array_elements_text(c->'products')), q);
        sent := sent + 1;
      end loop;
      cfg := jsonb_set(cfg, '{osm_cursor}', to_jsonb(cur % combos));
    else
      logs := logs || 'OSM: cities / queries mein koi pehchani city ya business type nahi'::text;
    end if;
  end if;
  update settings set value = cfg where key = 'ingest' and value is distinct from cfg;

  if tot > 0 then
    if coalesce(cfg->>'auto_assign', 'true') <> 'false' then perform public.auto_distribute(250); end if;
    insert into ingest_runs(trigger, status, finished_at, leads_added, rfqs_added, log)
    values ('osm', 'ok', now(), tot, 0, to_jsonb(logs));
    insert into announcements(body, expires_at) values ('🗺 OpenStreetMap: ' || tot || ' naye leads add hue (free)', now() + interval '36 hours');
  elsif cardinality(logs) > 0 then
    insert into ingest_runs(trigger, status, finished_at, leads_added, rfqs_added, log) values ('osm', 'ok', now(), 0, 0, to_jsonb(logs));
  end if;
  if extract(minute from now()) < 5 then delete from osm_jobs where created_at < now() - interval '30 days'; end if;
  perform set_config('crm.sys', 'off', true);
  return jsonb_build_object('added', tot, 'sent', sent, 'today', today_added, 'target', target);
end $function$;
CREATE OR REPLACE FUNCTION public.task_due_tick()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare u record; n int := 0; t0 timestamptz := now() - interval '15 minutes';
begin
  if extract(minute from now()) = 7 then delete from task_alerts where at < now() - interval '30 days'; end if;
  -- nothing fell due that was not told yet (nearly every minute) → done
  if not exists (select 1 from tasks t where not t.done and t.due_at > t0 and t.due_at <= now()
                   and not exists (select 1 from task_alerts a where a.kind = 'task' and a.ref_id = t.id and a.due_at = t.due_at))
     and not exists (select 1 from leads l where l.next_follow_up > t0 and l.next_follow_up <= now()
                   and not exists (select 1 from task_alerts a where a.kind = 'followup' and a.ref_id = l.id and a.due_at = l.next_follow_up))
     and not exists (select 1 from quote_fu f where f.due_at > t0 and f.due_at <= now()
                   and not exists (select 1 from task_alerts a where a.kind = 'quote' and a.ref_id = f.quote_id and a.due_at = f.due_at)) then return 0; end if;
  for u in
    with due as (
      select 'task'::text k, t.id, t.due_at at_, t.assignee_id who, t.title what, l.company co
        from tasks t left join leads l on l.id = t.lead_id
       where not t.done and t.due_at > now() - interval '15 minutes' and t.due_at <= now()
      union all
      select 'followup', l.id, l.next_follow_up, l.owner_id, 'Follow-up call', l.company
        from leads l
       where l.next_follow_up > now() - interval '15 minutes' and l.next_follow_up <= now()
         and l.status in ('new','contacted','interested','quote_sent','demo','negotiation')
         and not exists (select 1 from quote_fu f join quotations q on q.id = f.quote_id where q.lead_id = l.id and q.status = 'sent' and f.due_at = l.next_follow_up and f.user_id = l.owner_id)
      union all
      select 'quote', q.id, f.due_at, f.user_id, 'Quotation follow-up: ' || q.quote_no, coalesce(l.company, q.to_party->>'name')
        from quote_fu f join quotations q on q.id = f.quote_id left join leads l on l.id = q.lead_id
       where f.due_at > now() - interval '15 minutes' and f.due_at <= now() and q.status = 'sent'
    ), fresh as (
      insert into task_alerts(kind, ref_id, due_at)
      select d.k, d.id, d.at_ from due d join profiles p on p.id = d.who and p.active
      on conflict do nothing returning kind, ref_id, due_at
    )
    select d.who, count(*) c, min(d.k) k, min(d.id) id,
           min(d.what) what, min(d.co) co, min(d.at_) at_,
           string_agg(d.what || coalesce(' — ' || d.co, ''), ', ' order by d.at_, d.id) list
      from due d join fresh f on f.kind = d.k and f.ref_id = d.id and f.due_at = d.at_
     group by d.who
  loop
    if u.c = 1 then
      perform notify(u.who, 'task_due', '⏰ ' || left(u.what, 150),
        concat_ws(' · ', case when position(coalesce(u.co, '') in u.what) = 0 then u.co end, to_char(u.at_ at time zone 'Asia/Kolkata', 'FMHH12:MI am')), '#/tasks', u.id);
    else
      perform notify(u.who, 'task_due', '⏰ ' || u.c || ' tasks due', left(u.list, 400), '#/tasks');
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;
CREATE OR REPLACE FUNCTION public.ops_tick()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  st ops_state; since timestamptz; v_hr timestamptz := date_trunc('hour', now()); r record; k text;
  s_site int := 0; s_db int := 0; s_job int := 0; s_fe int := 0; s_mail int := 0; s_imp int := 0; s_bk int := 0; s_speed int := 0; s_adsk int := 0; s_enq int := 0; v_acfg jsonb; v_aenv text; v_ad timestamptz;
  v_full boolean := extract(minute from now())::int % 5 = 0;
  maxc int; conns int; v_code int; v_err text; v_to boolean; v_at timestamptz; last_bk timestamptz; pc pc_backup; maxrun bigint;
begin
  select * into st from ops_state where id = 1 for update;
  since := coalesce(st.full_at, st.last_tick, now() - interval '5 minutes');

  -- 0 · the website itself: read the last probe, then send the next one (2 misses in a row = down)
  if st.probe_id is not null then
    select status_code, error_msg, timed_out, created into v_code, v_err, v_to, v_at from net._http_response where id = st.probe_id;
    if found then
      if v_code between 200 and 399 then
        update ops_state set site_code = v_code, site_ms = round(extract(epoch from v_at - st.probe_at) * 1000), site_at = now(), site_fails = 0 where id = 1;
        perform ops_clear('site:down');
      else
        update ops_state set site_code = v_code, site_at = now(), site_fails = site_fails + 1 where id = 1;
        if st.site_fails + 1 >= 2 then
          perform ops_note('site:down', 'website', 'crit', 'CRM website is down',
            coalesce('HTTP ' || v_code, '') || coalesce(' · ' || v_err, '') || case when v_to then ' · timeout' else '' end || E'\nURL: ' || st.site_url,
            'website · GitHub Pages', 'Check the GitHub Pages deploy and status — did the Pages build for the last commit fail?', null, 1, true);
          s_site := 2;
        else s_site := 1; end if;
      end if;
    elsif st.probe_at < now() - interval '3 minutes' then
      update ops_state set site_fails = site_fails + 1 where id = 1;
    end if;
  end if;
  update ops_state set probe_id = net.http_get(url := st.site_url || '?wt=' || extract(epoch from now())::bigint, timeout_milliseconds := 15000),
                       probe_at = now() where id = 1;

  -- Every minute: the website (above) and one look for something new. The full round (jobs, mail, sync, screen errors, speed,
  -- database, backups, Autodesk, enquiries) runs every 5 minutes, or at once when that look finds something.
  if not v_full and s_site = 0 and st.full_at > now() - interval '6 minutes'
     and not exists (select 1 from cron.job_run_details d where d.runid > st.last_runid and d.status = 'failed')
     and not exists (select 1 from client_errors where last_at > since)
     and not exists (select 1 from ops_slow where at > since)
     and not exists (select 1 from outlook_sync_state o where not o.ok and o.run_at > since)
     and not exists (select 1 from email_outbox where error is not null and status not in ('sent', 'cancelled') and created_at > since) then
    update ops_state set last_tick = now() where id = 1;
    return 'quick';
  end if;

  -- 1 · background jobs (pg_cron): failed runs since the last look · runs stuck > 15 min
  select max(runid) into maxrun from cron.job_run_details;
  for r in select j.jobname, d.return_message, count(*) over (partition by j.jobname) c,
                  row_number() over (partition by j.jobname order by d.runid desc) rn
             from cron.job_run_details d join cron.job j on j.jobid = d.jobid
            where d.runid > coalesce(st.last_runid, maxrun - 200) and d.status = 'failed' loop
    continue when r.rn > 1;
    perform ops_note('job:' || r.jobname, 'job', case when r.jobname in ('crm-backup', 'crm-outlook-sync', 'crm-backup-watch') then 'high' else 'med' end,
      'Background job failed: ' || r.jobname, r.return_message, 'job · ' || r.jobname,
      'Job ' || r.jobname || ' is failing — check its command in cron.job and the error above, then fix the function.', null, r.c::int);
    s_job := 2;
  end loop;
  for r in select j.jobname, d.start_time from cron.job_run_details d join cron.job j on j.jobid = d.jobid
            where d.runid > maxrun - 3000 and d.status in ('running', 'starting') and d.start_time < now() - interval '15 minutes' loop
    perform ops_note('jobstuck:' || r.jobname, 'job', 'med', 'Job stuck: ' || r.jobname,
      'Started ' || to_char(r.start_time at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST and has not finished yet.', 'job · ' || r.jobname,
      'The job has run for more than 15 minutes — check for a lock or a long query.', null, 1, true);
    s_job := greatest(s_job, 1);
  end loop;
  for k in select fp from ops_issues where fp like 'jobstuck:%' and state and status in ('open', 'watching') loop
    if not exists (select 1 from cron.job_run_details d join cron.job j on j.jobid = d.jobid
                    where j.jobname = substr(k, 10) and d.runid > maxrun - 3000 and d.status in ('running', 'starting')
                      and d.start_time < now() - interval '15 minutes') then perform ops_clear(k); end if;
  end loop;

  -- 2 · email: queued > 20 min · failed sends
  select count(*), min(created_at) into r from (select created_at from email_outbox where status = 'queued' and created_at < now() - interval '20 minutes') q;
  if r.count > 0 then
    perform ops_note('mail:stuck', 'email', case when r.count >= 5 then 'high' else 'med' end, r.count || ' mail stuck in the queue',
      'email_outbox: ' || r.count || ' mail "queued" for over 20 min (oldest ' || round(extract(epoch from now() - r.min) / 60) || ' min).',
      'email · outbox', 'Check the sending route (Outlook / Gmail) — see which account the stuck mail belongs to and read its error.', null, 1, true);
    s_mail := 1;
  else perform ops_clear('mail:stuck'); end if;
  for r in select left(error, 160) e, count(*) c, count(distinct user_id) ppl from email_outbox
            where error is not null and status not in ('sent', 'cancelled') and created_at > since - interval '1 minute' group by 1 loop
    perform ops_note('mail:err:' || md5(r.e), 'email', 'high', 'Mail not sent: ' || left(r.e, 90), r.e, 'email · outbox',
      'Sending failed — read the error, then check the account, token and address.', r.ppl::int, r.c::int);
    s_mail := 2;
  end loop;

  -- 3 · Outlook mailbox sync (per person) · lead imports (IndiaMART / portals / verify)
  for r in select o.user_id, o.error, p.full_name from outlook_sync_state o left join profiles p on p.id = o.user_id
            where not o.ok and o.run_at > since - interval '1 minute' loop
    perform ops_note('outlook:' || r.user_id, 'import', 'high', 'Outlook mail sync failed — ' || coalesce(r.full_name, 'user'),
      r.error, 'job · outlook-sync', 'This person''s Outlook connection broke — have them reconnect via Profile → Outlook, or fix it based on the error.', 1, 1, true);
    s_imp := 2;
  end loop;
  for r in select o.user_id from outlook_sync_state o where o.ok and o.run_at > since - interval '1 minute' loop
    perform ops_clear('outlook:' || r.user_id);
  end loop;
  for r in select trigger, status, left(log::text, 1500) lg from ingest_runs
            where started_at > since - interval '1 minute' and status not in ('ok', 'running') and trigger <> 'autodesk' loop
    perform ops_note('import:' || r.trigger, 'import', 'med', 'Lead import failed: ' || r.trigger, r.lg, 'function · auto-ingest',
      'Read the auto-ingest function log (above) — check the portal response, key and format.', null, 1);
    s_imp := greatest(s_imp, 1);
  end loop;

  -- 4 · screen errors (client_errors, migration 115)
  for r in select md5(left(msg, 120)) h, max(msg) msg, max(route) route, sum(n) c, count(distinct user_id) ppl,
                  string_agg(distinct who, ', ') whos, max(stack) stk, max(ua) ua
             from client_errors where last_at > since group by 1 loop
    k := 'fe:' || r.h;
    perform ops_note(k, 'frontend',
      case when (select count(distinct user_id) from client_errors where md5(left(msg, 120)) = r.h and last_at > now() - interval '24 hours') >= 3 then 'high' else 'med' end,
      'Screen error: ' || left(r.msg, 100),
      r.msg || E'\n\n' || coalesce(r.stk, '') || E'\n\nUsers: ' || coalesce(r.whos, '?') || E'\nBrowser: ' || coalesce(r.ua, '?'),
      'page · ' || coalesce(nullif(r.route, ''), '?'),
      'This JS error comes from the CRM code — use the stack to find the file and line, then fix it.',
      (select count(distinct user_id) from client_errors where md5(left(msg, 120)) = r.h and last_at > now() - interval '24 hours')::int, 0);
    -- the count = how often it really happened since this problem (re)opened (client_errors already counts repeats)
    update ops_issues i set n = greatest(1, (select coalesce(sum(e.n), 0) from client_errors e where md5(left(e.msg, 120)) = r.h and e.last_at >= i.first_at - interval '2 minutes')) where i.fp = k;
    s_fe := greatest(s_fe, 1);
  end loop;

  -- 5 · slow pages (> 4 s to open, sent by the app)
  for r in select route, count(*) c, max(ms) mx, round(avg(ms)) av, count(distinct user_id) ppl from ops_slow where at > since group by 1 loop
    perform ops_note('slow:' || r.route, 'speed',
      case when (select count(*) from ops_slow where route = r.route and at > now() - interval '24 hours') >= 15 then 'med' else 'low' end,
      initcap(r.route) || ' page is slow to open',
      'Last check: ' || r.c || case when r.c = 1 then ' load' else ' loads' end || ', avg ' || round(r.av / 1000.0, 1) || 's, max ' || round(r.mx / 1000.0, 1) || 's (only loads over 4s are counted).',
      'page · ' || r.route, 'Find the slow query / data load on this page — add an index, a limit or a cache.', r.ppl::int, 0);
    update ops_issues i set n = greatest(1, (select count(*) from ops_slow o where o.route = r.route and o.at >= i.first_at - interval '2 minutes')),
           people = greatest(i.people, (select count(distinct user_id) from ops_slow o where o.route = r.route and o.at >= i.first_at - interval '2 minutes')) where i.fp = 'slow:' || r.route;
    s_speed := 1;
  end loop;

  -- 6 · database: connections · long queries · (hourly) slow statements
  select setting::int into maxc from pg_settings where name = 'max_connections';
  select count(*) into conns from pg_stat_activity;
  if conns > maxc * 0.85 then
    perform ops_note('db:conns', 'database', 'high', 'Database connections almost full', conns || ' / ' || maxc || ' connections in use.', 'database',
      'Something is opening too many connections — check pg_stat_activity to see what.', null, 1, true);
    s_db := 2;
  else perform ops_clear('db:conns'); end if;
  for r in select pid, left(query, 600) q, now() - query_start dur, usename from pg_stat_activity
            where state = 'active' and query_start < now() - interval '5 minutes' and pid <> pg_backend_pid()
              and backend_type = 'client backend' and query not ilike '%pg_net%' limit 3 loop
    perform ops_note('db:long:' || md5(r.q), 'database', 'med', 'Query running for ' || round(extract(epoch from r.dur) / 60) || ' min',
      r.q, 'database · ' || coalesce(r.usename, '?'), 'Long query — run EXPLAIN and add an index or a filter.', null, 1, true);
    s_db := greatest(s_db, 1);
  end loop;
  for k in select fp from ops_issues where fp like 'db:long:%' and state and status in ('open', 'watching') loop
    if not exists (select 1 from pg_stat_activity where state = 'active' and query_start < now() - interval '5 minutes'
                    and md5(left(query, 600)) = substr(k, 9)) then perform ops_clear(k); end if;
  end loop;
  if coalesce(st.slow_at, '-infinity') < now() - interval '1 hour' then
    begin
      for r in execute $q$ select queryid::text qid, left(query, 600) q, round(mean_exec_time) ms, calls
                            from extensions.pg_stat_statements s join pg_roles ro on ro.oid = s.userid
                           where ro.rolname in ('authenticated', 'anon', 'service_role') and calls >= 20 and mean_exec_time > 1500
                           order by mean_exec_time desc limit 5 $q$ loop
        perform ops_note('db:slowq:' || r.qid, 'database', 'low', 'Slow query: avg ' || round(r.ms / 1000.0, 1) || 's (' || r.calls || ' calls)',
          r.q, 'database', 'This query is slow again and again — run EXPLAIN ANALYZE, then add an index or make the query lighter.', null, 0);
      end loop;
    exception when others then null;   -- pg_stat_statements missing / no access
    end;
    update ops_state set slow_at = now() where id = 1;
  end if;

  -- 7 · backups: cloud copy < 26 h · PC backup (if set up) < 48 h
  select max(created_at) into last_bk from storage.objects where bucket_id = 'backups' and name like '%.json.gz';
  if last_bk is null or last_bk < now() - interval '26 hours' then
    perform ops_note('backup:cloud', 'backup', 'high', 'Nightly backup missing',
      'Last cloud backup: ' || coalesce(to_char(last_bk at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST', 'never'),
      'job · crm-backup', 'Read the backup edge function log — did the crm-backup job run, and what was the error?', null, 0, true);
    s_bk := 2;
  else perform ops_clear('backup:cloud'); end if;
  select * into pc from pc_backup where id = 1;
  if pc.key_hash is not null and coalesce(pc.last_ok, pc.created_at) < now() - interval '48 hours' then
    perform ops_note('backup:pc', 'backup', 'med', 'PC backup has not run for 2 days',
      'Last PC backup: ' || coalesce(to_char(pc.last_ok at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'never') || coalesce(E'\nError: ' || pc.last_error, ''),
      'backup · ' || coalesce(pc.last_pc, 'PC'), 'Is the backup PC switched on? Is its scheduled task running?', null, 0, true);
    s_bk := greatest(s_bk, 1);
  else perform ops_clear('backup:pc'); end if;

  -- 9 · Autodesk sync (adsk-sync): failed runs · keys + CSN saved but no fresh subscriptions for 30 h
  select value into v_acfg from settings where key = 'autodesk';
  v_aenv := case when v_acfg->>'env' = 'live' then 'live' else 'stg' end;
  for r in select left(log::text, 1500) lg, count(*) over () c from ingest_runs
            where trigger = 'autodesk' and started_at > since - interval '1 minute' and status not in ('ok', 'running') loop
    perform ops_note('adsk:err:' || md5(r.lg), 'autodesk', case when v_aenv = 'live' then 'high' else 'med' end,
      'Autodesk sync failed (' || upper(v_aenv) || ')', r.lg, 'function · adsk-sync',
      'Read the error above and the adsk-sync function log — check the Autodesk keys (Supabase secrets ADSK_' || upper(v_aenv) || '_CLIENT_ID / _SECRET), the partner CSN and the export status in adsk_runs.', null, r.c::int);
    s_adsk := 2;
  end loop;
  if v_acfg is not null and v_acfg ? (v_aenv || '_token_ok')
     and (coalesce(jsonb_array_length(case when jsonb_typeof(v_acfg->'csns') = 'array' then v_acfg->'csns' end), 0) > 0 or coalesce(v_acfg->>'csn', '') <> '') then
    select max(finished_at) into v_ad from adsk_runs where env = v_aenv and kind = 'subscriptions' and status = 'done';
    if v_ad is null or v_ad < now() - interval '30 hours' then
      perform ops_note('adsk:stale', 'autodesk', 'med', 'Autodesk subscriptions not refreshed for 30 h (' || upper(v_aenv) || ')',
        'Last good subscription sync: ' || coalesce(to_char(v_ad at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST', 'never'),
        'job · adsk-sync', 'The daily Autodesk export did not finish — check the adsk-sync cron job, adsk_runs (status / error) and the function log.', null, 1, true);
      s_adsk := greatest(s_adsk, 1);
    else perform ops_clear('adsk:stale'); end if;
  else perform ops_clear('adsk:stale'); end if;

  -- 10 · enquiry mails → RFQs (outlook-sync / mail-sync): failed RFQ inserts · an auto RFQ that reads like a vendor's price list
  for r in select coalesce(reason, 'error') rs, max(subject) sj, count(*) c from mail_enquiry_log
            where result = 'error' and at > since - interval '1 minute' group by 1 loop
    perform ops_note('enq:err:' || md5(r.rs), 'enquiry', 'med', 'Enquiry mail → RFQ failed',
      left(r.rs || coalesce(E'\nMail: ' || r.sj, ''), 1500), 'function · outlook-sync / mail-sync',
      'An enquiry mail passed the rule but the RFQ insert failed — read the error, check the rfqs table / triggers and the function log, then make the RFQ by hand from the mail.', null, r.c::int);
    s_enq := 2;
  end loop;
  for r in select x.id, x.rfq_no, x.company, x.product from rfqs x
            where x.source = 'email' and x.created_at > since - interval '1 minute'
              and (coalesce(x.product, '') || ' ' || coalesce(x.details, '')) ~* '(price\s*-?\s*lists?|pricelists?|rate\s*(list|card)s?|price\s+sheets?)'
              and (coalesce(x.product, '') || ' ' || coalesce(x.details, '')) ~* '(please\s+find|\mpfa\M|attached|attachment|enclosed|herewith)'
              and (coalesce(x.product, '') || ' ' || coalesce(x.details, '')) !~* '\m(send|share|provide|need|needed|require|required|want|looking\s+for|kindly\s+quote|please\s+quote|quote\s+us)\M' loop
    perform ops_note('enq:vendor:' || r.id, 'enquiry', 'med', 'Auto RFQ looks like a vendor price list — ' || coalesce(r.rfq_no, '#' || r.id),
      coalesce(r.company, '') || ' · ' || coalesce(r.product, ''), 'function · outlook-sync / mail-sync (_shared/enquiry.ts)',
      'A mail that seems to SEND us a price list became an RFQ. Open the RFQ: if it is a vendor mail, remove it (and the lead it made) and tighten sendsPriceList() in _shared/enquiry.ts for both functions.', null, 1);
    s_enq := greatest(s_enq, 1);
  end loop;

  -- the hour squares (worst state of the hour wins)
  insert into ops_hours(hr, chk, state)
  select v_hr, c, v from (values ('site', s_site), ('db', s_db), ('job', s_job), ('fe', s_fe), ('mail', s_mail), ('imp', s_imp), ('bk', s_bk), ('speed', s_speed), ('adsk', s_adsk), ('enq', s_enq)) x(c, v)
  on conflict (hr, chk) do update set state = excluded.state where ops_hours.state < excluded.state;

  -- housekeeping
  if extract(minute from now()) < 5 then
    delete from ops_hours where hr < now() - interval '3 days';
    delete from ops_slow where at < now() - interval '14 days';
    delete from ops_issues where status in ('fixed', 'auto') and coalesce(fixed_at, last_at) < now() - interval '30 days';
  end if;
  update ops_state set last_tick = now(), full_at = now(), last_runid = coalesce(maxrun, last_runid) where id = 1;
  return 'ok';
end $function$;
-- old job history (one row per run, never cleaned until now) goes with the weekly cleanup; 30 days stay
do $$ begin
  if exists (select 1 from cron.job where jobname = 'crm-cleanup') then
    perform cron.schedule('crm-cleanup', (select schedule from cron.job where jobname = 'crm-cleanup' limit 1), $c$
  delete from public.audit_log   where at < now() - interval '180 days';
  delete from public.ingest_runs where started_at < now() - interval '90 days';
  delete from public.announcements where expires_at < now() - interval '7 days';
  delete from cron.job_run_details where start_time < now() - interval '30 days';
$c$);
  end if;
end $$;

-- ---------------------------------------------------------------- D · the ⏰ card in one request (runs with the person's own rights)
create or replace function public.my_due(p_from timestamptz, p_to timestamptz, p_open text[]) returns jsonb language plpgsql stable set search_path to 'public' as $f$
declare me uuid := auth.uid(); ap boolean := public.is_obf_approver();
begin
  if me is null then return null; end if;
  return jsonb_build_object(
    'tasks', coalesce((select jsonb_agg(to_jsonb(x) order by x.due_at) from (
        select t.id, t.title, t.due_at, t.lead_id, l.company from tasks t left join leads l on l.id = t.lead_id
         where t.assignee_id = me and not t.done and t.due_at >= p_from and t.due_at <= p_to order by t.due_at limit 50) x), '[]'),
    'leads', coalesce((select jsonb_agg(to_jsonb(x) order by x.next_follow_up) from (
        select l.id, l.company, l.next_follow_up from leads l
         where l.owner_id = me and l.status::text = any(p_open) and l.next_follow_up >= p_from and l.next_follow_up <= p_to order by l.next_follow_up limit 50) x), '[]'),
    'quotes', coalesce((select jsonb_agg(to_jsonb(x) order by x.due_at) from (
        select f.quote_id, f.due_at, f.sent_at, q.quote_no, q.lead_id, coalesce(l.company, q.to_party->>'name') company
          from quote_fu f join quotations q on q.id = f.quote_id left join leads l on l.id = q.lead_id
         where f.user_id = me and q.status = 'sent' and f.due_at >= p_from - interval '7 days' and f.due_at <= p_to order by f.due_at limit 50) x), '[]'),
    'obfs', coalesce((select jsonb_agg(to_jsonb(x) order by x.w desc, case when x.w then x.submitted_at end, x.decided_at desc) from (
        (select true w, o.id, o.obf_no, o.status, o.customer, o.grand_total, o.subtotal, o.contribution, o.owner_id, o.submitted_at, o.decided_at, o.decided_by, o.decision_note
           from obfs o where ap and o.status = 'pending' and o.owner_id <> me order by o.submitted_at limit 20)
        union all
        (select false, o.id, o.obf_no, o.status, o.customer, o.grand_total, o.subtotal, o.contribution, o.owner_id, o.submitted_at, o.decided_at, o.decided_by, o.decision_note
           from obfs o where o.owner_id = me and o.status in ('approved', 'rejected') and o.decided_at >= now() - interval '7 days' order by o.decided_at desc limit 20)) x), '[]'));
end $f$;
revoke all on function public.my_due(timestamptz, timestamptz, text[]) from public, anon;
grant execute on function public.my_due(timestamptz, timestamptz, text[]) to authenticated;
