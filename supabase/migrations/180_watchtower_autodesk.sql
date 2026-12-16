-- 180 (16 Dec 2026): Watchtower learns the CRM's newer parts.
--  · Autodesk sync (adsk-sync, 175–177) gets its own check + hour row ("adsk"):
--      - a failed sync run (ingest_runs trigger 'autodesk') → "Autodesk sync failed" (was "Lead import failed: autodesk")
--      - keys work and a partner CSN is saved, but no subscriptions arrived for 30 h → "not refreshed" (clears itself)
--  · ops_snapshot gets an 'adsk' block (env, active subscriptions, customers linked, last good sync, fails in 24 h)
--    and the lead-import numbers no longer count Autodesk runs.
-- ops_tick / ops_snapshot keep their bodies; only these parts are swapped in place (safe to run twice).
do $m$
declare d text; n int;
  sec text := $q$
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

  -- the hour squares$q$;
begin
  -- ---------------------------------------------------------------- ops_tick
  d := pg_get_functiondef('public.ops_tick'::regproc);
  if position('adsk:stale' in d) = 0 then
    n := 0;
    if position('s_speed int := 0;' in d) > 0 then d := replace(d, 's_speed int := 0;', 's_speed int := 0; s_adsk int := 0; v_acfg jsonb; v_aenv text; v_ad timestamptz;'); n := n + 1; end if;
    if position($q$where started_at > since - interval '1 minute' and status not in ('ok', 'running') loop$q$ in d) > 0 then
      d := replace(d, $q$where started_at > since - interval '1 minute' and status not in ('ok', 'running') loop$q$,
                      $q$where started_at > since - interval '1 minute' and status not in ('ok', 'running') and trigger <> 'autodesk' loop$q$); n := n + 1; end if;
    if position(E'\n  -- the hour squares' in d) > 0 then d := replace(d, E'\n  -- the hour squares', sec); n := n + 1; end if;
    if position($q$('speed', s_speed)) x(c, v)$q$ in d) > 0 then d := replace(d, $q$('speed', s_speed)) x(c, v)$q$, $q$('speed', s_speed), ('adsk', s_adsk)) x(c, v)$q$); n := n + 1; end if;
    if n <> 4 then raise exception '180: ops_tick — only % of 4 places found', n; end if;
    execute d;
  end if;

  -- ---------------------------------------------------------------- ops_snapshot
  d := pg_get_functiondef('public.ops_snapshot'::regproc);
  if position($q$'adsk', $q$ in d) = 0 then
    n := 0;
    if position($q$(select count(*) from ingest_runs where started_at > now() - interval '24 hours'),$q$ in d) > 0 then
      d := replace(d, $q$(select count(*) from ingest_runs where started_at > now() - interval '24 hours'),$q$,
                      $q$(select count(*) from ingest_runs where started_at > now() - interval '24 hours' and trigger <> 'autodesk'),$q$); n := n + 1; end if;
    if position($q$(select count(*) from ingest_runs where started_at > now() - interval '24 hours' and status not in ('ok', 'running')),$q$ in d) > 0 then
      d := replace(d, $q$(select count(*) from ingest_runs where started_at > now() - interval '24 hours' and status not in ('ok', 'running')),$q$,
                      $q$(select count(*) from ingest_runs where started_at > now() - interval '24 hours' and status not in ('ok', 'running') and trigger <> 'autodesk'),$q$); n := n + 1; end if;
    if position($q$    'hours', (select jsonb_object_agg$q$ in d) > 0 then
      d := replace(d, $q$    'hours', (select jsonb_object_agg$q$, $q$    'adsk', (select jsonb_build_object('env', e.env, 'on', s.value ? (e.env || '_token_ok'),
              'active', (select count(*) from adsk_subs a where a.env = e.env and a.status ilike 'active'),
              'linked', (select count(distinct a.lead_id) from adsk_subs a where a.env = e.env and a.lead_id is not null),
              'last', (select max(x.finished_at) from adsk_runs x where x.env = e.env and x.kind = 'subscriptions' and x.status = 'done'),
              'fails', (select count(*) from ingest_runs x where x.trigger = 'autodesk' and x.started_at > now() - interval '24 hours' and x.status not in ('ok', 'running')))
              from settings s cross join lateral (select case when s.value->>'env' = 'live' then 'live' else 'stg' end env) e where s.key = 'autodesk'),
    'hours', (select jsonb_object_agg$q$); n := n + 1; end if;
    if n <> 3 then raise exception '180: ops_snapshot — only % of 3 places found', n; end if;
    execute d;
  end if;
end $m$;
