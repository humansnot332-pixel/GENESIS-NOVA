-- 174 · Watchtower in English: issue titles, details, hints and the admin bell text.
-- Same logic as 173; only the words change. Rows already open keep their old text until they fire again.

create or replace function public.ops_note(p_fp text, p_src text, p_sev text, p_title text, p_detail text default null,
  p_place text default null, p_hint text default null, p_people int default null, p_inc int default 1, p_state boolean default false)
returns bigint language plpgsql security definer set search_path = public as $$
declare r ops_issues; rank_new int; rank_old int; was text; alert boolean := false;
begin
  select * into r from ops_issues where fp = p_fp for update;
  if not found then
    insert into ops_issues(fp, src, sev, title, detail, place, hint, people, n, state)
    values (p_fp, p_src, p_sev, left(p_title, 200), left(p_detail, 4000), left(p_place, 120), left(p_hint, 600), coalesce(p_people, 0), greatest(1, p_inc), p_state)
    returning * into r;
    alert := r.sev in ('crit', 'high');
  else
    was := r.status;
    rank_new := array_position(array['low', 'med', 'high', 'crit'], p_sev); rank_old := array_position(array['low', 'med', 'high', 'crit'], r.sev);
    update ops_issues set
      n = case when status in ('fixed', 'auto') then greatest(1, p_inc) else n + greatest(0, p_inc) end, last_at = now(),
      sev = case when rank_new > rank_old then p_sev else sev end,
      title = left(p_title, 200), detail = coalesce(left(p_detail, 4000), detail), place = coalesce(left(p_place, 120), place),
      hint = coalesce(left(p_hint, 600), hint), people = greatest(people, coalesce(p_people, 0)), state = p_state,
      status = case when status in ('fixed', 'auto') then 'open'
                    when status = 'muted' and coalesce(muted_until, now()) <= now() then 'open' else status end,
      first_at = case when status in ('fixed', 'auto') then now() else first_at end,
      fixed_at = case when status in ('fixed', 'auto') then null else fixed_at end
    where id = r.id returning * into r;
    alert := was in ('fixed', 'auto') and r.sev in ('crit', 'high');
  end if;
  -- ping the Admins (bell + phone) — once in 6 h per problem, never while muted
  if (alert or (r.sev in ('crit', 'high') and r.status = 'open')) and coalesce(r.alerted_at, '-infinity') < now() - interval '6 hours' then
    insert into notifications(user_id, kind, title, body, link)
    select p.id, 'system', '🛰️ Watchtower: ' || left(r.title, 80),
           case r.sev when 'crit' then 'Critical' else 'High' end || ' · ' || coalesce(r.place, r.src) || ' — open Watchtower in Claude; a fix prompt is ready there.',
           '#/dashboard'
      from profiles p where p.active and p.role = 'admin';
    update ops_issues set alerted_at = now() where id = r.id;
  end if;
  return r.id;
end $$;

create or replace function public.ops_tick() returns text
language plpgsql security definer set search_path = public as $$
declare
  st ops_state; since timestamptz; v_hr timestamptz := date_trunc('hour', now()); r record; k text;
  s_site int := 0; s_db int := 0; s_job int := 0; s_fe int := 0; s_mail int := 0; s_imp int := 0; s_bk int := 0; s_speed int := 0;
  maxc int; conns int; v_code int; v_err text; v_to boolean; v_at timestamptz; last_bk timestamptz; pc pc_backup; maxrun bigint;
begin
  select * into st from ops_state where id = 1 for update;
  since := coalesce(st.last_tick, now() - interval '5 minutes');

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
            where started_at > since - interval '1 minute' and status not in ('ok', 'running') loop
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

  -- 8 · the website itself: read the last probe, then send the next one (2 misses in a row = down)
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

  -- the hour squares (worst state of the hour wins)
  insert into ops_hours(hr, chk, state)
  select v_hr, c, v from (values ('site', s_site), ('db', s_db), ('job', s_job), ('fe', s_fe), ('mail', s_mail), ('imp', s_imp), ('bk', s_bk), ('speed', s_speed)) x(c, v)
  on conflict (hr, chk) do update set state = greatest(ops_hours.state, excluded.state);

  -- housekeeping
  if extract(minute from now()) = 3 then
    delete from ops_hours where hr < now() - interval '3 days';
    delete from ops_slow where at < now() - interval '14 days';
    delete from ops_issues where status in ('fixed', 'auto') and coalesce(fixed_at, last_at) < now() - interval '30 days';
  end if;
  update ops_state set last_tick = now(), last_runid = coalesce(maxrun, last_runid) where id = 1;
  return 'ok';
end $$;
revoke all on function public.ops_tick() from public, anon, authenticated;

-- the rows already in the list (only slow-page ones so far) get the English title / hint now
update public.ops_issues set title = initcap(substr(fp, 6)) || ' page is slow to open',
       hint = 'Find the slow query / data load on this page — add an index, a limit or a cache.'
 where fp like 'slow:%' and title like '% page slow khul raha';
