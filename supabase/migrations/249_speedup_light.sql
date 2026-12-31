-- 249 · "Speed up now", made light. On 31 Dec 2026 it cleared 76,012 old records and tuned 35 tables in 13 seconds, and every open screen started again
--        in the same moment: the small server was busy for three minutes, answers took 2.4 s on average instead of 0.13 s, and 23 of them failed.
create or replace function public.dev_speedup(p_id bigint, p_step text, p_by text default 'you') returns jsonb language plpgsql security definer set search_path = public as $$
declare a ops_apps; run jsonb; r record; n int := 0; m int; k text; t0 timestamptz := clock_timestamp();
begin
  select * into a from ops_apps where id = p_id for update;
  if not found then return '{"error":"App not found"}'; end if;
  if not a.is_crm then return '{"error":"This app has its own server. Use the speed prompt."}'; end if;
  run := coalesce(a.speed_run, '{}');
  if p_step = 'start' then
    if a.speed_at > now() - interval '15 minutes' then
      return jsonb_build_object('error', 'It ran ' || greatest(1, round(extract(epoch from now() - a.speed_at) / 60)) || ' min ago. The next one is possible at ' || to_char((a.speed_at + interval '15 minutes') at time zone 'Asia/Kolkata', 'FMHH12:MI am') || '.', 'wait', true);
    end if;
    run := jsonb_build_object('at', now(), 'by', left(p_by, 20), 'before', dev_speed_probe());
    update ops_apps set speed_run = run where id = p_id; return run;
  end if;
  if not run ? 'at' then return '{"error":"Press the button again"}'; end if;
  if p_step = 'stuck' then                  -- the app's own requests only: never a backup, a background job or a migration
    for r in select pid, state from pg_stat_activity where pid <> pg_backend_pid() and backend_type = 'client backend' and usename in ('authenticator', 'authenticated', 'anon', 'service_role')
               and ((state = 'active' and query_start < now() - interval '1 minute') or (state like 'idle in transaction%' and state_change < now() - interval '1 minute')) loop
      n := n + (case when r.state = 'active' then pg_cancel_backend(r.pid) else pg_terminate_backend(r.pid) end)::int;
    end loop;
  elsif p_step = 'tidy' then                -- no longer here: clearing records in office hours kept the small server busy. The weekly night job does it
    n := 0;
  elsif p_step = 'tune' then                -- only tables that changed so much that the database may pick a long way; one second at most
    perform set_config('lock_timeout', '500ms', true);
    for r in select relname from pg_stat_user_tables where schemaname = 'public' and n_mod_since_analyze > greatest(500, n_live_tup * 0.2) order by n_mod_since_analyze::numeric / greatest(n_live_tup, 1) desc limit 3 loop
      exit when clock_timestamp() - t0 > interval '1 second';
      begin execute format('analyze public.%I', r.relname); n := n + 1; exception when others then null; end;
    end loop;
  elsif p_step = 'fresh' then               -- every open CRM starts again with the newest version, one after the other within ten minutes; not while somebody types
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
  return jsonb_build_object('n', (run->>p_step)::int, 'more', false);
end $$;

-- what a run did for the people: their answers in the 20 minutes before and the 15 minutes after
create or replace function public.dev_speed_log(p_id bigint, p_log jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(l.x || jsonb_build_object('b', (select round(sum(ms)::numeric / nullif(sum(n), 0)) from ops_speed where app_id = p_id and t >= l.p - interval '20 minutes' and t < l.p having sum(n) >= 5),
                                                      'a', (select round(sum(ms)::numeric / nullif(sum(n), 0)) from ops_speed where app_id = p_id and t > l.p and t <= l.p + interval '15 minutes' having sum(n) >= 5),
                                                      'open', now() < l.p + interval '20 minutes') order by l.i), '[]')
    from (select x, i, date_bin('5 minutes', (x->>'at')::timestamptz, timestamptz '2000-01-01') p from jsonb_array_elements(coalesce(p_log, '[]')) with ordinality q(x, i)) l
$$;
revoke all on function public.dev_speed_log(bigint, jsonb), public.dev_speedup(bigint, text, text) from public, anon, authenticated;
do $do$
declare f text;
begin
  f := pg_get_functiondef('public.dev_speed(bigint,int)'::regprocedure);
  if position('dev_speed_log(' in f) = 0 then
    if position('''log'', a.speed_log,' in f) = 0 then raise exception 'another version of dev_speed'; end if;
    execute replace(f, '''log'', a.speed_log,', '''log'', dev_speed_log(p_id, a.speed_log),');
  end if;
  f := pg_get_functiondef('public.dev_speed_why(ops_speed,boolean)'::regprocedure);
  if position('Speed up now' in f) = 0 then
    if position('  if s.load >= 50 or s.db >= 200 then' in f) = 0 then raise exception 'another version of dev_speed_why'; end if;
    f := replace(f, '  if s.load >= 50 or s.db >= 200 then', E'  if exists (select 1 from ops_apps a, jsonb_array_elements(a.speed_log) l where a.is_crm and (l->>''at'')::timestamptz > s.t - interval ''5 minutes'' and (l->>''at'')::timestamptz < s.t + interval ''5 minutes'' and coalesce((l->>''tidy'')::int, 0) > 1000) then\n    return ''"Speed up now" cleared old records and tuned tables: too much at once for the small server.'';\n  end if;\n  if s.load >= 50 or s.db >= 200 then');
    f := replace(f, 'where d.runid > (select max(runid) - 3000 from cron.job_run_details)', 'where x.jobname <> ''dev-pulse'' and d.runid > (select max(runid) - 3000 from cron.job_run_details)');
    execute f;
  end if;
end $do$;
-- a run that stopped half way
update public.ops_apps set speed_run = null where (speed_run->>'at')::timestamptz < now() - interval '2 minutes';
