-- 246 · Speed in the Developer Panel: how fast every app was, five minutes at a time, when it was slow and why, and a button that speeds
-- the CRM up.
--   Who measures: the people's own screens. The CRM and every app with pulse.js 3 send, about every five minutes, a few numbers: how many
--   answers came, how long they took, how many took over a second, the slowest one (its address without parameters), how long pages took to
--   open and how long the screen could not react. No names, no text, no customer data. The database adds its own two: the time it needed for
--   an answer and how busy it was. An app without pulse.js 3 still has the time its website needs to answer.
--   Also here: "website answer" was wrong (often 5 s): pg_net writes down all requests it sends together at the moment the last one is back.

create table if not exists public.ops_speed (
  app_id bigint not null references public.ops_apps(id) on delete cascade,
  t timestamptz not null,                                                                     -- start of the five minutes
  n int not null default 0, ms bigint not null default 0, slow int not null default 0, mx int not null default 0, w text,      -- answers of the server
  pn int not null default 0, pms bigint not null default 0, pmx int not null default 0, pw text,                               -- pages / the app opened
  lt bigint not null default 0, up bigint not null default 0,                                 -- ms the screen could not react · ms it was looked at
  seen text[] not null default '{}', who text[] not null default '{}',                        -- who / which device reported · who had to wait
  site int, db real, load real,                                                               -- website ms · database ms per answer · database busy %
  lvl smallint not null default 0, why text, src text,                                        -- 0 fast · 1 a bit slow · 2 slow
  primary key (app_id, t));
alter table public.ops_speed enable row level security;
revoke all on public.ops_speed from anon, authenticated;
alter table public.ops_apps add column if not exists speed_auto boolean not null default false,
  add column if not exists speed_at timestamptz, add column if not exists speed_run jsonb, add column if not exists speed_log jsonb not null default '[]';

create or replace function public.dev_int(p text, p_max int) returns int language sql immutable set search_path = public as $$
  select case when p ~ '^\d{1,12}$' then least(p::bigint, p_max)::int else 0 end
$$;

-- one report from one screen
create or replace function public.dev_speed_put(p_app bigint, p jsonb, p_by text) returns void language plpgsql security definer set search_path = public as $$
declare v_t timestamptz := date_bin('5 minutes', now(), timestamptz '2000-01-01'); n int := dev_int(p->>'n', 5000); pn int := dev_int(p->>'pn', 500);
  ms int := dev_int(p->>'ms', 60000000); slow int := least(dev_int(p->>'slow', 5000), dev_int(p->>'n', 5000)); mx int := dev_int(p->>'mx', 600000);
  pms int := dev_int(p->>'pms', 60000000); pmx int := dev_int(p->>'pmx', 600000); lt int := dev_int(p->>'lt', 3600000); up int := dev_int(p->>'up', 3600000);
  w text := nullif(btrim(dev_clean(regexp_replace(coalesce(p->>'w', ''), '[^A-Za-z0-9_./ -]', '', 'g'), 60)), ''); pw text := nullif(btrim(dev_clean(regexp_replace(coalesce(p->>'pw', ''), '[^A-Za-z0-9_./# -]', '', 'g'), 60)), '');
  by_ text[] := case when p_by is null then '{}' else array[left(p_by, 40)] end;
begin
  if n + pn + up = 0 then return; end if;
  if n = 0 then ms := 0; mx := 0; w := null; end if;
  if pn = 0 then pms := 0; pmx := 0; pw := null; end if;
  insert into ops_speed as s (app_id, t, n, ms, slow, mx, w, pn, pms, pmx, pw, lt, up, seen, who)
  values (p_app, v_t, n, ms, slow, mx, w, pn, pms, pmx, pw, least(lt, up), up, by_, case when slow > 0 or pmx >= 4000 then by_ else '{}' end)
  on conflict (app_id, t) do update set n = s.n + excluded.n, ms = s.ms + excluded.ms, slow = s.slow + excluded.slow,
    w = case when excluded.mx > s.mx then excluded.w else s.w end, mx = greatest(s.mx, excluded.mx),
    pn = s.pn + excluded.pn, pms = s.pms + excluded.pms, pw = case when excluded.pmx > s.pmx then excluded.pw else s.pw end, pmx = greatest(s.pmx, excluded.pmx),
    lt = s.lt + excluded.lt, up = s.up + excluded.up,
    seen = case when excluded.seen <@ s.seen or cardinality(s.seen) >= 60 then s.seen else s.seen || excluded.seen end,
    who = case when excluded.who <@ s.who or cardinality(s.who) >= 60 then s.who else s.who || excluded.who end;
end $$;

-- the CRM's screens
create or replace function public.speed_note(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare a bigint;
begin
  if auth.uid() is null or p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 1000 then return; end if;
  select id into a from ops_apps where is_crm limit 1;
  if a is not null then perform dev_speed_put(a, p, auth.uid()::text); end if;
end $$;

-- how long one request of the uptime check really took; null = it went out together with others and only their common end is known
create or replace function public.ops_net_ms(p_id bigint, p_sent timestamptz) returns int language sql stable security definer set search_path = public as $$
  select case when x.ms < 1500 or not exists (select 1 from net._http_response o where o.created = x.created and o.id <> p_id) then greatest(1, x.ms) end
    from (select r.created, round(extract(epoch from r.created - p_sent) * 1000)::int ms from net._http_response r where r.id = p_id) x
$$;

-- fast, a bit slow or slow
create or replace function public.dev_speed_level(s ops_speed) returns smallint language sql immutable set search_path = public as $$
  select (case when (s.n >= 5 and s.ms >= s.n * 1000::bigint) or (s.slow >= 3 and s.slow >= s.n * 0.2) or s.pmx >= 10000 or (s.n = 0 and s.pn = 0 and s.site >= 5000) then 2
               when (s.n >= 5 and s.ms >= s.n * 400::bigint) or (s.slow >= 2 and s.slow >= s.n * 0.05) or s.pmx >= 4000 or (s.n = 0 and s.pn = 0 and s.site >= 2000) then 1 else 0 end)::smallint
$$;
create or replace function public.dev_names(p text[]) returns text language sql stable security definer set search_path = public as $$
  select string_agg(split_part(full_name, ' ', 1), ', ' order by full_name) from (select full_name from profiles where id::text = any(p) order by full_name limit 4) x
$$;
create or replace function public.dev_speed_why(s ops_speed, p_crm boolean) returns text language plpgsql stable security definer set search_path = public as $$
declare j record; one boolean := cardinality(s.who) = 1 and cardinality(s.seen) > 1;
begin
  if not p_crm then
    return case when s.n = 0 and s.pn = 0 then 'The website itself answered slowly.' when one then 'Only one device had to wait: its internet or the device itself.' end;
  end if;
  if s.load >= 50 or s.db >= 200 then
    select x.jobname, extract(epoch from coalesce(d.end_time, now()) - d.start_time) secs into j from cron.job_run_details d join cron.job x on x.jobid = d.jobid
     where d.runid > (select max(runid) - 3000 from cron.job_run_details) and d.start_time < s.t + interval '5 minutes' and coalesce(d.end_time, now()) > s.t
       and coalesce(d.end_time, now()) - d.start_time > interval '3 seconds' order by 2 desc limit 1;
    return 'The database was busy' || coalesce(' (' || round(s.load::numeric) || '%)', '') || '.' || coalesce(' A background job was running: ' || j.jobname || ', ' || round(j.secs) || ' s.', '');
  end if;
  if s.db is null then return null; end if;
  return 'The server was fast' || case when one then '. Only ' || coalesce(dev_names(s.who), 'one person') || ' had to wait: their internet or computer.' else ': the internet or the computer was slow' || coalesce(' (' || dev_names(s.who) || ')', '') || '.' end;
end $$;

-- every five minutes: the database's own numbers, then the verdict on the last few five-minute parts
create or replace function public.dev_speed_tick() returns text language plpgsql security definer set search_path = public as $$
declare b timestamptz := date_bin('5 minutes', now(), timestamptz '2000-01-01') - interval '5 minutes'; crm ops_apps; was jsonb; c numeric; ms numeric; tot numeric; secs numeric; r record; v_db real; v_load real; k text;
begin
  select * into crm from ops_apps where is_crm limit 1;
  if crm.id is not null then
    begin
      execute $q$ select sum(s.calls) filter (where r.rolname = 'authenticated'), sum(s.total_exec_time) filter (where r.rolname = 'authenticated'), sum(s.total_exec_time)
                    from extensions.pg_stat_statements(false) s join pg_roles r on r.oid = s.userid $q$ into c, ms, tot;
      select value into was from ops_cache where key = 'speed_last';
      secs := extract(epoch from now() - (was->>'at')::timestamptz);
      if secs between 60 and 900 then
        if c - (was->>'c')::numeric >= 20 and ms >= (was->>'ms')::numeric then v_db := (ms - (was->>'ms')::numeric) / (c - (was->>'c')::numeric); end if;
        if tot >= (was->>'tot')::numeric then v_load := least(100, (tot - (was->>'tot')::numeric) / (secs * 1000 * 2) * 100); end if;      -- two processors
      end if;
      insert into ops_cache(key, value, at) values ('speed_last', jsonb_build_object('at', now(), 'c', c, 'ms', ms, 'tot', tot), now()) on conflict (key) do update set value = excluded.value, at = now();
    exception when others then null; end;                                                     -- the statistics are not there: the screens' numbers are enough
    insert into ops_speed as s (app_id, t, site, db, load) values (crm.id, b, (select site_ms from ops_state where id = 1 and site_at > now() - interval '10 minutes'), v_db, v_load)
    on conflict (app_id, t) do update set site = coalesce(excluded.site, s.site), db = coalesce(excluded.db, s.db), load = coalesce(excluded.load, s.load);
  end if;
  for r in select s as x, a.is_crm from ops_speed s join ops_apps a on a.id = s.app_id where s.t between b - interval '15 minutes' and b loop
    update ops_speed set lvl = dev_speed_level(r.x), why = case when dev_speed_level(r.x) > 0 then dev_speed_why(r.x, r.is_crm) end
     where app_id = (r.x).app_id and t = (r.x).t and (lvl <> dev_speed_level(r.x) or (dev_speed_level(r.x) > 0 and why is distinct from dev_speed_why(r.x, r.is_crm)));
  end loop;
  -- by itself, if the owner switched it on: ten slow minutes with a busy database, at most once an hour
  if crm.speed_auto and coalesce(crm.speed_at, '-infinity') < now() - interval '1 hour'
     and (select count(*) from ops_speed where app_id = crm.id and t in (b, b - interval '5 minutes') and lvl > 0 and (load >= 50 or db >= 200)) = 2 then
    foreach k in array array['start', 'stuck', 'tune', 'done'] loop perform dev_speedup(crm.id, k, 'by itself'); end loop;
  end if;
  if extract(minute from now()) < 5 then delete from ops_speed where t < now() - interval '15 days'; end if;
  return 'ok';
end $$;

-- the same everyday work every time, to compare before and after (ms, the middle one of five)
create or replace function public.dev_speed_probe() returns numeric language plpgsql security definer set search_path = public as $$
declare a numeric[] := '{}'; t timestamptz;
begin
  for i in 1..5 loop
    t := clock_timestamp();
    perform count(*) from leads where lock_until > now();
    perform to_jsonb(q) from (select * from quotations order by created_at desc limit 40) q;
    perform count(*) from quotations where created_at > now() - interval '30 days';
    perform count(*) from notifications where created_at > now() - interval '7 days';
    a := a || (extract(epoch from clock_timestamp() - t) * 1000)::numeric;
  end loop;
  return (select round(x, 1) from unnest(a) x order by x offset 2 limit 1);
end $$;

-- the button: short steps, one call each, so that nothing waits long and the panel can show how far it is
create or replace function public.dev_speedup(p_id bigint, p_step text, p_by text default 'you') returns jsonb language plpgsql security definer set search_path = public as $$
declare a ops_apps; run jsonb; r record; n int := 0; m int; k text; t0 timestamptz := clock_timestamp();
begin
  select * into a from ops_apps where id = p_id for update;
  if not found then return '{"error":"App not found"}'; end if;
  if not a.is_crm then return '{"error":"This app has its own server. Use the speed prompt."}'; end if;
  run := coalesce(a.speed_run, '{}');
  if p_step = 'start' then
    run := jsonb_build_object('at', now(), 'by', left(p_by, 20), 'before', dev_speed_probe());
    update ops_apps set speed_run = run where id = p_id; return run;
  end if;
  if not run ? 'at' then return '{"error":"Press the button again"}'; end if;
  if p_step = 'stuck' then                  -- the app's own requests only: never a backup, a background job or a migration
    for r in select pid, state from pg_stat_activity where pid <> pg_backend_pid() and backend_type = 'client backend' and usename in ('authenticator', 'authenticated', 'anon', 'service_role')
               and ((state = 'active' and query_start < now() - interval '1 minute') or (state like 'idle in transaction%' and state_change < now() - interval '1 minute')) loop
      n := n + (case when r.state = 'active' then pg_cancel_backend(r.pid) else pg_terminate_backend(r.pid) end)::int;
    end loop;
  elsif p_step = 'tidy' then                -- the record of finished background jobs, older than 14 days, a part at a time
    delete from cron.job_run_details where runid in (select runid from cron.job_run_details where end_time < now() - interval '14 days' order by runid limit 20000);
    get diagnostics n = row_count;
  elsif p_step = 'tune' then                -- how the tables look today, so that the database picks the shortest way
    perform set_config('lock_timeout', '1s', true);
    for r in select relname from pg_stat_user_tables where schemaname = 'public' and n_mod_since_analyze > greatest(20, n_live_tup * 0.01) order by n_mod_since_analyze::numeric / greatest(n_live_tup, 1) desc loop
      exit when clock_timestamp() - t0 > interval '4 seconds';
      begin execute format('analyze public.%I', r.relname); n := n + 1; exception when others then null; end;
    end loop;
  elsif p_step = 'fresh' then               -- every open CRM takes the newest version and starts with an empty memory; not while somebody types
    insert into settings(key, value, updated_by, updated_at) values ('app_fresh', jsonb_build_object('at', now()), (select owner_id from ops_dev where id = 1), now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
    select count(*) into n from profiles where active and last_seen > now() - interval '5 minutes';
  elsif p_step = 'done' then
    run := run || jsonb_build_object('after', dev_speed_probe());
    update ops_apps set speed_at = now(), speed_run = null, speed_log = (select coalesce(jsonb_agg(x order by i), '[]') from jsonb_array_elements(jsonb_build_array(run) || speed_log) with ordinality q(x, i) where i <= 10) where id = p_id;
    return run;
  else return '{"error":"Unknown step"}'; end if;
  run := jsonb_set(run, array[p_step], to_jsonb(coalesce((run->>p_step)::int, 0) + n));
  update ops_apps set speed_run = run where id = p_id;
  return jsonb_build_object('n', (run->>p_step)::int, 'more', p_step = 'tidy' and n = 20000);
end $$;

-- a short line for every app (overview) …
create or replace function public.dev_speed_brief(p_app bigint) returns jsonb language sql stable security definer set search_path = public as $$
  with d as (select * from ops_speed where app_id = p_app and t > now() - interval '7 days'), l as (select * from d where t > now() - interval '20 minutes'), own as (select sum(n) > 0 yes from d)
  select jsonb_build_object('now', (select case when o.yes then round(sum(l.ms)::numeric / nullif(sum(l.n), 0)) else (select x.site from d x where x.site is not null order by x.t desc limit 1) end from l),
    'normal', (select round(percentile_cont(0.5) within group (order by case when o.yes then d.ms::numeric / d.n else d.site end)::numeric) from d where case when o.yes then d.n >= 5 else d.site is not null end),
    'lvl', (select max(lvl) from d where t >= date_bin('5 minutes', now(), timestamptz '2000-01-01') - interval '10 minutes'),
    'slow', (select count(*) from d where lvl > 0 and t >= (dev_today()::timestamp at time zone 'Asia/Kolkata')), 'site', not coalesce(o.yes, false), 'any', exists (select 1 from d)) from own o
$$;
-- … and everything for its page. p_days: 1 = parts of 10 minutes, 7 = parts of an hour
create or replace function public.dev_speed(p_id bigint, p_days int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a ops_apps; step interval := case when p_days >= 7 then interval '1 hour' else interval '10 minutes' end; t1 timestamptz; t0 timestamptz; own boolean; res jsonb; day0 timestamptz := dev_today()::timestamp at time zone 'Asia/Kolkata';
begin
  select * into a from ops_apps where id = p_id; if not found then return '{"error":"App not found"}'; end if;
  t1 := date_bin(step, now(), timestamptz '2000-01-01'); t0 := t1 - case when p_days >= 7 then interval '167 hours' else interval '1430 minutes' end;
  select coalesce(sum(n), 0) > 0 into own from ops_speed where app_id = p_id and t > now() - interval '7 days';
  with s as (select *, case when own then case when n > 0 then ms::numeric / n end else site end v from ops_speed where app_id = p_id and t >= t0),
  g as (select date_bin(step, t, timestamptz '2000-01-01') b, case when own then sum(ms)::numeric / nullif(sum(n), 0) else avg(site) end v, min(v) lo, max(v) hi, sum(n) n, sum(slow) slow, max(mx) mx, (array_agg(w order by mx desc))[1] w,
               avg(db) db, avg(load) load, max(cardinality(seen)) ppl, max(lvl) lvl, sum(pms)::numeric / nullif(sum(pn), 0) pv, max(pmx) pmx, (array_agg(pw order by pmx desc))[1] pw, sum(lt)::numeric / nullif(sum(up), 0) jam
          from s group by 1),
  bad as (select t, lvl, n, ms, slow, mx, w, pmx, pw, why, who, sum(case when t - prev <= interval '10 minutes' then 0 else 1 end) over (order by t) grp
            from (select *, lag(t) over (order by t) prev from ops_speed where app_id = p_id and lvl > 0) q),
  mom as (select min(t) f, max(t) + interval '5 minutes' e, max(lvl) lvl, sum(ms)::numeric / nullif(sum(n), 0) v, sum(slow) slow, sum(n) n, max(mx) mx, (array_agg(w order by mx desc))[1] w, max(pmx) pmx, (array_agg(pw order by pmx desc))[1] pw,
                 (array_agg(why order by lvl desc, mx desc) filter (where why is not null))[1] why, (select array_agg(distinct y) from bad b2, unnest(b2.who) y where b2.grp = bad.grp) who from bad group by grp order by 1 desc limit 20)
  select jsonb_build_object('own', own, 'days', p_days, 'step', extract(epoch from step)::int, 't0', t0, 't1', t1,
    'pts', (select coalesce(jsonb_agg(jsonb_build_array(round(extract(epoch from b - t0) / extract(epoch from step))::int, round(v), round(lo), round(hi), n, slow, mx, w, round(db::numeric, 1), round(load::numeric, 1), ppl, lvl, round(pv), pmx, pw, round(jam, 4)) order by b), '[]') from g),
    'mom', (select coalesce(jsonb_agg(jsonb_build_object('f', f, 'e', e, 'lvl', lvl, 'v', round(v), 'slow', slow, 'n', n, 'mx', mx, 'w', w, 'pmx', pmx, 'pw', pw, 'why', why, 'ppl', coalesce(cardinality(who), 0), 'who', case when a.is_crm then dev_names(who) end) order by f desc), '[]') from mom),
    'day', (select jsonb_build_object('n', coalesce(sum(n), 0), 'slow', coalesce(sum(slow), 0), 'mx', max(mx), 'at', (array_agg(t order by mx desc))[1], 'w', (array_agg(w order by mx desc))[1], 'pv', round(sum(pms)::numeric / nullif(sum(pn), 0)), 'jam', round(sum(lt)::numeric / nullif(sum(up), 0), 4)) from ops_speed where app_id = p_id and t >= day0),
    'srv', (select max(t) + interval '5 minutes' from ops_speed where app_id = p_id and src = 'srv' and t >= t0), 'brief', dev_speed_brief(p_id), 'auto', a.speed_auto, 'log', a.speed_log,
    'fx', case when a.is_crm then coalesce((select value->>'mode' from settings where key = 'screen_fx'), 'calm') end) into res;
  return res;
end $$;

create or replace function public.dev_speed_set(p_id bigint, p_auto boolean, p_fx text) returns text language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from ops_apps where id = p_id and is_crm) then return 'Only the CRM has this'; end if;
  if p_auto is not null then update ops_apps set speed_auto = p_auto where id = p_id; end if;
  if p_fx is not null then
    if p_fx not in ('full', 'calm', 'off') then return 'Unknown choice'; end if;
    insert into settings(key, value, updated_by, updated_at) values ('screen_fx', jsonb_build_object('mode', p_fx), (select owner_id from ops_dev where id = 1), now())
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  end if;
  return 'ok';
end $$;

-- the functions of the panel that change a little
do $do$
declare f text; miss text := 'another version of the function:';
begin
  f := pg_get_functiondef('public.dev_do(text,jsonb)'::regprocedure);
  if position('''speedup''' in f) = 0 then
    if position('  case p_do' in f) = 0 then raise exception '% dev_do', miss; end if;
    f := replace(f, '  case p_do', E'  if p_do = ''speed'' then return dev_speed(v_id, case when p->>''days'' = ''7'' then 7 else 1 end); end if;\n  if p_do = ''speedup'' then return dev_speedup(v_id, coalesce(p->>''step'', '''')); end if;\n  case p_do\n    when ''speed_set''  then r := dev_speed_set(v_id, (p->>''auto'')::boolean, p->>''fx'');');
    execute f;
  end if;
  f := pg_get_functiondef('public.dev_snapshot()'::regprocedure);
  if position('dev_speed_brief' in f) = 0 then
    if position('''probe_at'' - ''due_day'' || jsonb_build_object(' in f) = 0 then raise exception '% dev_snapshot', miss; end if;
    execute replace(f, '''probe_at'' - ''due_day'' || jsonb_build_object(', '''probe_at'' - ''due_day'' - ''speed_run'' - ''speed_log'' || jsonb_build_object(''speed'', dev_speed_brief(a.id),');
  end if;
  f := pg_get_functiondef('public.dev_ingest(text,jsonb)'::regprocedure);
  if position('dev_speed_put' in f) = 0 then
    if position('  for e in select x from' in f) = 0 then raise exception '% dev_ingest', miss; end if;
    execute replace(f, '  for e in select x from', E'  if jsonb_typeof(p->''sp'') = ''object'' then perform dev_speed_put(a.id, p->''sp'', sid); end if;\n  for e in select x from');
  end if;
  f := pg_get_functiondef('public.dev_tick()'::regprocedure);
  if position('dev_speed_tick' in f) = 0 then
    if position('greatest(1, round(extract(epoch from v_at - a.probe_at) * 1000)) else site_ms end' in f) = 0 or position(E'  return got || '' checked'';' in f) = 0 then raise exception '% dev_tick', miss; end if;
    f := replace(f, 'greatest(1, round(extract(epoch from v_at - a.probe_at) * 1000)) else site_ms end', 'coalesce(ops_net_ms(a.probe_id, a.probe_at), site_ms) else site_ms end');
    f := replace(f, '        if up then', E'        if up and ops_net_ms(a.probe_id, a.probe_at) is not null then\n          insert into ops_speed as s (app_id, t, site) values (a.id, date_bin(''5 minutes'', a.probe_at, timestamptz ''2000-01-01''), ops_net_ms(a.probe_id, a.probe_at)) on conflict (app_id, t) do update set site = excluded.site;\n        end if;\n        if up then');
    f := replace(f, E'  return got || '' checked'';', E'  begin perform dev_speed_tick(); exception when others then raise warning ''speed: %'', sqlerrm; end;      -- never at the cost of the uptime check\n  return got || '' checked'';');
    execute f;
  end if;
  f := pg_get_functiondef('public.ops_tick()'::regprocedure);
  if position('ops_net_ms' in f) = 0 then
    if position('site_ms = round(extract(epoch from v_at - st.probe_at) * 1000)' in f) = 0 then raise exception '% ops_tick', miss; end if;
    execute replace(f, 'site_ms = round(extract(epoch from v_at - st.probe_at) * 1000)', 'site_ms = coalesce(ops_net_ms(st.probe_id, st.probe_at), site_ms)');
  end if;
end $do$;

-- open screens hear about the two new switches (244: only these keys of "settings" are signalled)
do $do$
declare k text := $k$ any (array['quote_layout', 'company', 'app_off', 'erp_access', 'privacy', 'screen_fx', 'app_fresh'])$k$;
begin
  execute 'create or replace trigger live_i after insert on public.settings for each row when (new.key =' || k || ') execute function public.live_row()';
  execute 'create or replace trigger live_u after update on public.settings for each row when (new.key =' || k || ' and old.value is distinct from new.value) execute function public.live_row()';
  execute 'create or replace trigger live_d after delete on public.settings for each row when (old.key =' || k || ') execute function public.live_row()';
end $do$;

-- the pages that took over 4 s in the last days (they were noted already) are the first slow moments
insert into public.ops_speed as s (app_id, t, pn, pms, pmx, pw, seen, who, lvl, why)
select a.id, date_bin('5 minutes', o.at, timestamptz '2000-01-01'), count(*), sum(o.ms), max(o.ms), (array_agg(o.route order by o.ms desc))[1], array_agg(distinct o.user_id::text), array_agg(distinct o.user_id::text), case when max(o.ms) >= 10000 then 2 else 1 end, null
  from public.ops_slow o join public.ops_apps a on a.is_crm where o.at > now() - interval '15 days' and o.user_id is not null group by 1, 2 on conflict do nothing;

revoke all on function public.dev_int(text, int), public.dev_speed_put(bigint, jsonb, text), public.speed_note(jsonb), public.ops_net_ms(bigint, timestamptz), public.dev_speed_level(public.ops_speed), public.dev_names(text[]),
  public.dev_speed_why(public.ops_speed, boolean), public.dev_speed_tick(), public.dev_speed_probe(), public.dev_speedup(bigint, text, text), public.dev_speed_brief(bigint), public.dev_speed(bigint, int), public.dev_speed_set(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.speed_note(jsonb) to authenticated;

-- three minutes past: at the full five minutes many jobs send their requests together, and then nobody can tell how long the website alone took
select cron.schedule('dev-pulse', '3-58/5 * * * *', 'select public.dev_tick()');
