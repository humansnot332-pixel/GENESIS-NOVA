-- =====================================================================
--  173 · Watchtower — the CRM's health monitor (shown OUTSIDE the CRM, in a private Claude page
--   that reads it through the owner's Supabase connector: select public.ops_snapshot()).
--   Every minute ops_tick() looks at the backend (background jobs, mail queue, Outlook sync,
--   lead imports, backups, database) and the frontend (screen errors from client_errors, slow
--   pages from ops_slow, the website itself via a pg_net probe) and keeps one row per problem in
--   ops_issues (same problem again → its count goes up). Critical / High problems ping the Admins
--   (bell + phone push) at most once in 6 hours per problem.
--   Nothing here is readable from the app (no policies): only the owner's connector / service role.
-- =====================================================================

create table if not exists public.ops_issues (
  id          bigserial primary key,
  fp          text not null unique,                  -- fingerprint: same problem → same row
  src         text not null,                         -- website | database | job | frontend | email | import | backup | speed
  sev         text not null default 'med' check (sev in ('crit', 'high', 'med', 'low')),
  title       text not null,
  detail      text,
  place       text,
  hint        text,
  n           int not null default 1,
  people      int not null default 0,
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  status      text not null default 'open' check (status in ('open', 'watching', 'muted', 'fixed', 'auto')),
  muted_until timestamptz,
  fixed_at    timestamptz,
  alerted_at  timestamptz,
  state       boolean not null default false         -- a "condition" problem (site down, mail stuck …): closes itself when it clears
);
create index if not exists ops_issues_last_idx on public.ops_issues(last_at desc);

create table if not exists public.ops_hours (       -- one square per hour per check: 0 ok · 1 watch · 2 bad
  hr    timestamptz not null,
  chk   text not null,
  state smallint not null default 0,
  primary key (hr, chk)
);

create table if not exists public.ops_state (
  id         smallint primary key default 1 check (id = 1),
  last_tick  timestamptz,
  site_url   text not null default 'https://humansnot332-pixel.github.io/GENESIS-NOVA/',
  probe_id   bigint,
  probe_at   timestamptz,
  site_code  int,
  site_ms    int,
  site_at    timestamptz,
  site_fails int not null default 0,
  slow_at    timestamptz                             -- last hourly slow-query scan
);
insert into public.ops_state(id) values (1) on conflict do nothing;

create table if not exists public.ops_slow (        -- a CRM page that took long to open (sent by the app)
  id      bigserial primary key,
  at      timestamptz not null default now(),
  user_id uuid,
  route   text,
  ms      int
);
create index if not exists ops_slow_at_idx on public.ops_slow(at desc);

alter table public.ops_issues enable row level security;
alter table public.ops_hours  enable row level security;
alter table public.ops_state  enable row level security;
alter table public.ops_slow   enable row level security;
revoke all on public.ops_issues, public.ops_hours, public.ops_state, public.ops_slow from anon, authenticated;

-- private: never in the backup files
create or replace function public.backup_tables()
 returns table(name text, pk text[])
 language sql stable security definer set search_path to 'public'
as $function$
  select c.relname::text,
         coalesce((select array_agg(a.attname::text order by array_position(i.indkey::int2[], a.attnum))
                     from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
                    where i.indrelid = c.oid and i.indisprimary), '{}')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p')
     and c.relname not in ('push_subs', 'undo_state', 'pc_backup')      -- phone push keys / undo state / PC backup key
     and c.relname not like 'chat\_%' and c.relname <> 'chats'   -- team chat is private to its members
     and c.relname not like 'ops\_%'                              -- Watchtower (health monitor) — owner only
   order by c.relname
$function$;

-- ---------------------------------------------------------------- note / clear one problem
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
           case r.sev when 'crit' then 'Critical' else 'High' end || ' · ' || coalesce(r.place, r.src) || ' — Claude mein Watchtower kholo, wahan fix ka prompt ready hai.',
           '#/dashboard'
      from profiles p where p.active and p.role = 'admin';
    update ops_issues set alerted_at = now() where id = r.id;
  end if;
  return r.id;
end $$;

create or replace function public.ops_clear(p_fp text) returns void
language sql security definer set search_path = public as $$
  update ops_issues set status = 'auto', fixed_at = now() where fp = p_fp and state and status in ('open', 'watching');
$$;

-- ---------------------------------------------------------------- the app reports a slow page (> 4 s to open)
create or replace function public.log_slow_page(p_route text, p_ms int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_ms is null or p_ms < 1000 or p_ms > 600000 then return; end if;
  if (select count(*) from ops_slow where user_id = auth.uid() and at > now() - interval '1 hour') >= 30 then return; end if;
  insert into ops_slow(user_id, route, ms) values (auth.uid(), left(p_route, 40), p_ms);
end $$;
revoke all on function public.log_slow_page(text, int) from public, anon;
grant execute on function public.log_slow_page(text, int) to authenticated;

-- ---------------------------------------------------------------- every minute: look at everything once
alter table public.ops_state add column if not exists last_runid bigint;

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
      'Background job fail: ' || r.jobname, r.return_message, 'job · ' || r.jobname,
      'Job ' || r.jobname || ' fail ho raha hai — cron.job mein iska command aur upar ka error dekho, function theek karo.', null, r.c::int);
    s_job := 2;
  end loop;
  for r in select j.jobname, d.start_time from cron.job_run_details d join cron.job j on j.jobid = d.jobid
            where d.runid > maxrun - 3000 and d.status in ('running', 'starting') and d.start_time < now() - interval '15 minutes' loop
    perform ops_note('jobstuck:' || r.jobname, 'job', 'med', 'Job atka hua: ' || r.jobname,
      'Shuru hua ' || to_char(r.start_time at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST, abhi tak khatam nahi.', 'job · ' || r.jobname,
      'Job 15 minute se zyada chal raha hai — lock / lambi query check karo.', null, 1, true);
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
    perform ops_note('mail:stuck', 'email', case when r.count >= 5 then 'high' else 'med' end, r.count || ' mail queue mein atke',
      'email_outbox: ' || r.count || ' mail "queued" 20 min se zyada (sabse purana ' || round(extract(epoch from now() - r.min) / 60) || ' min).',
      'email · outbox', 'Mail bhejne wala rasta (Outlook / Gmail) check karo — atke mail kis account ke hain, unka error dekho.', null, 1, true);
    s_mail := 1;
  else perform ops_clear('mail:stuck'); end if;
  for r in select left(error, 160) e, count(*) c, count(distinct user_id) ppl from email_outbox
            where error is not null and status not in ('sent', 'cancelled') and created_at > since - interval '1 minute' group by 1 loop
    perform ops_note('mail:err:' || md5(r.e), 'email', 'high', 'Mail nahi gaya: ' || left(r.e, 90), r.e, 'email · outbox',
      'Mail fail hua — error padho, account / token / address check karo.', r.ppl::int, r.c::int);
    s_mail := 2;
  end loop;

  -- 3 · Outlook mailbox sync (per person) · lead imports (IndiaMART / portals / verify)
  for r in select o.user_id, o.error, p.full_name from outlook_sync_state o left join profiles p on p.id = o.user_id
            where not o.ok and o.run_at > since - interval '1 minute' loop
    perform ops_note('outlook:' || r.user_id, 'import', 'high', 'Outlook mail sync fail — ' || coalesce(r.full_name, 'user'),
      r.error, 'job · outlook-sync', 'Is person ka Outlook connection toot gaya — Profile → Outlook dobara connect karwao, ya error ke hisaab se theek karo.', 1, 1, true);
    s_imp := 2;
  end loop;
  for r in select o.user_id from outlook_sync_state o where o.ok and o.run_at > since - interval '1 minute' loop
    perform ops_clear('outlook:' || r.user_id);
  end loop;
  for r in select trigger, status, left(log::text, 1500) lg from ingest_runs
            where started_at > since - interval '1 minute' and status not in ('ok', 'running') loop
    perform ops_note('import:' || r.trigger, 'import', 'med', 'Lead import fail: ' || r.trigger, r.lg, 'function · auto-ingest',
      'auto-ingest function ka log dekho (upar) — portal ka jawab / key / format check karo.', null, 1);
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
      r.msg || E'\n\n' || coalesce(r.stk, '') || E'\n\nKisko: ' || coalesce(r.whos, '?') || E'\nBrowser: ' || coalesce(r.ua, '?'),
      'page · ' || coalesce(nullif(r.route, ''), '?'),
      'CRM ke code mein ye JS error aa raha hai — stack se file / line dhoondo aur theek karo.',
      (select count(distinct user_id) from client_errors where md5(left(msg, 120)) = r.h and last_at > now() - interval '24 hours')::int, 0);
    -- the count = how often it really happened since this problem (re)opened (client_errors already counts repeats)
    update ops_issues i set n = greatest(1, (select coalesce(sum(e.n), 0) from client_errors e where md5(left(e.msg, 120)) = r.h and e.last_at >= i.first_at - interval '2 minutes')) where i.fp = k;
    s_fe := greatest(s_fe, 1);
  end loop;

  -- 5 · slow pages (> 4 s to open, sent by the app)
  for r in select route, count(*) c, max(ms) mx, round(avg(ms)) av, count(distinct user_id) ppl from ops_slow where at > since group by 1 loop
    perform ops_note('slow:' || r.route, 'speed',
      case when (select count(*) from ops_slow where route = r.route and at > now() - interval '24 hours') >= 15 then 'med' else 'low' end,
      initcap(r.route) || ' page slow khul raha',
      'Pichhli baar: ' || r.c || ' load, avg ' || round(r.av / 1000.0, 1) || 's, max ' || round(r.mx / 1000.0, 1) || 's (4s se upar wale hi gine jaate hain).',
      'page · ' || r.route, 'Is page ki query / data load dhoondo jo slow hai — index, limit ya cache lagao.', r.ppl::int, 0);
    update ops_issues i set n = greatest(1, (select count(*) from ops_slow o where o.route = r.route and o.at >= i.first_at - interval '2 minutes')),
           people = greatest(i.people, (select count(distinct user_id) from ops_slow o where o.route = r.route and o.at >= i.first_at - interval '2 minutes')) where i.fp = 'slow:' || r.route;
    s_speed := 1;
  end loop;

  -- 6 · database: connections · long queries · (hourly) slow statements
  select setting::int into maxc from pg_settings where name = 'max_connections';
  select count(*) into conns from pg_stat_activity;
  if conns > maxc * 0.85 then
    perform ops_note('db:conns', 'database', 'high', 'Database connections bhar gaye', conns || ' / ' || maxc || ' connections use mein.', 'database',
      'Kuch zyada connections khol raha hai — pg_stat_activity mein dekho kaun.', null, 1, true);
    s_db := 2;
  else perform ops_clear('db:conns'); end if;
  for r in select pid, left(query, 600) q, now() - query_start dur, usename from pg_stat_activity
            where state = 'active' and query_start < now() - interval '5 minutes' and pid <> pg_backend_pid()
              and backend_type = 'client backend' and query not ilike '%pg_net%' limit 3 loop
    perform ops_note('db:long:' || md5(r.q), 'database', 'med', 'Query ' || round(extract(epoch from r.dur) / 60) || ' min se chal rahi',
      r.q, 'database · ' || coalesce(r.usename, '?'), 'Lambi query — EXPLAIN karke index / filter lagao.', null, 1, true);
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
        perform ops_note('db:slowq:' || r.qid, 'database', 'low', 'Slow query: avg ' || round(r.ms / 1000.0, 1) || 's (' || r.calls || ' baar)',
          r.q, 'database', 'Ye query baar-baar slow chalti hai — EXPLAIN ANALYZE karke index lagao ya query chhoti karo.', null, 0);
      end loop;
    exception when others then null;   -- pg_stat_statements missing / no access
    end;
    update ops_state set slow_at = now() where id = 1;
  end if;

  -- 7 · backups: cloud copy < 26 h · PC backup (if set up) < 48 h
  select max(created_at) into last_bk from storage.objects where bucket_id = 'backups' and name like '%.json.gz';
  if last_bk is null or last_bk < now() - interval '26 hours' then
    perform ops_note('backup:cloud', 'backup', 'high', 'Raat ka backup nahi bana',
      'Aakhri cloud backup: ' || coalesce(to_char(last_bk at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ' IST', 'kabhi nahi'),
      'job · crm-backup', 'backup edge function ka log dekho — crm-backup job chala ki nahi, error kya hai.', null, 0, true);
    s_bk := 2;
  else perform ops_clear('backup:cloud'); end if;
  select * into pc from pc_backup where id = 1;
  if pc.key_hash is not null and coalesce(pc.last_ok, pc.created_at) < now() - interval '48 hours' then
    perform ops_note('backup:pc', 'backup', 'med', 'PC backup 2 din se nahi chala',
      'Aakhri PC backup: ' || coalesce(to_char(pc.last_ok at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'kabhi nahi') || coalesce(E'\nError: ' || pc.last_error, ''),
      'backup · ' || coalesce(pc.last_pc, 'PC'), 'Backup wala PC on hai? Uska task chal raha hai?', null, 0, true);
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
          perform ops_note('site:down', 'website', 'crit', 'CRM website nahi khul rahi',
            coalesce('HTTP ' || v_code, '') || coalesce(' · ' || v_err, '') || case when v_to then ' · timeout' else '' end || E'\nURL: ' || st.site_url,
            'website · GitHub Pages', 'GitHub Pages ka deploy / status check karo — aakhri commit ka Pages build fail to nahi hua?', null, 1, true);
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

-- ---------------------------------------------------------------- what the Watchtower page shows (one call)
create or replace function public.ops_snapshot() returns jsonb
language plpgsql security definer set search_path = public as $$
declare st ops_state; maxrun bigint; today timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'; res jsonb;
begin
  select * into st from ops_state where id = 1;
  select max(runid) into maxrun from cron.job_run_details;
  with jr as (
    select j.jobname, j.schedule, j.active, d.status, d.start_time, d.end_time, d.return_message, d.runid
      from cron.job j left join cron.job_run_details d on d.jobid = j.jobid and d.runid > maxrun - 12000 and d.start_time > now() - interval '24 hours'
  ), jobs as (
    select jobname, max(schedule) schedule, bool_and(active) active, count(runid) runs, count(*) filter (where status = 'failed') failed,
           max(start_time) last_at,
           (array_agg(status order by runid desc nulls last))[1] last_status,
           (array_agg(left(return_message, 200) order by runid desc nulls last) filter (where status = 'failed'))[1] last_err
      from jr group by jobname
  )
  select jsonb_build_object(
    'now', now(), 'last_tick', st.last_tick,
    'site', jsonb_build_object('url', st.site_url, 'code', st.site_code, 'ms', st.site_ms, 'at', st.site_at, 'fails', st.site_fails,
              'up24', (select round(100.0 * count(*) filter (where state < 2) / greatest(count(*), 1), 1) from ops_hours where chk = 'site' and hr > now() - interval '24 hours')),
    'db', jsonb_build_object('size', pg_size_pretty(pg_database_size(current_database())), 'bytes', pg_database_size(current_database()),
              'conns', (select count(*) from pg_stat_activity), 'max', (select setting::int from pg_settings where name = 'max_connections'),
              'long', (select count(*) from pg_stat_activity where state = 'active' and query_start < now() - interval '1 minute' and backend_type = 'client backend')),
    'jobs', (select jsonb_agg(to_jsonb(j) order by j.failed desc, j.jobname) from jobs j),
    'fe', jsonb_build_object('today', (select coalesce(sum(n), 0) from client_errors where last_at >= today),
              'people', (select count(distinct user_id) from client_errors where last_at >= today),
              'yday', (select coalesce(sum(n), 0) from client_errors where last_at >= today - interval '1 day' and last_at < today)),
    'mail', jsonb_build_object('sent', (select count(*) from email_outbox where sent_at >= today),
              'queued', (select count(*) from email_outbox where status = 'queued'),
              'stuck', (select count(*) from email_outbox where status = 'queued' and created_at < now() - interval '20 minutes'),
              'failed', (select count(*) from email_outbox where error is not null and status not in ('sent', 'cancelled') and created_at >= today)),
    'imp', jsonb_build_object('runs', (select count(*) from ingest_runs where started_at > now() - interval '24 hours'),
              'bad', (select count(*) from ingest_runs where started_at > now() - interval '24 hours' and status not in ('ok', 'running')),
              'last', (select max(started_at) from ingest_runs),
              'ol_ok', (select count(*) from outlook_sync_state where ok and run_at > now() - interval '1 hour'),
              'ol_bad', (select count(*) from outlook_sync_state where not ok and run_at > now() - interval '1 hour'),
              'ol_last', (select max(run_at) from outlook_sync_state)),
    'backup', jsonb_build_object('cloud', (select max(created_at) from storage.objects where bucket_id = 'backups' and name like '%.json.gz'),
              'pc_on', (select key_hash is not null from pc_backup where id = 1), 'pc', (select last_ok from pc_backup where id = 1)),
    'speed', jsonb_build_object('today', (select count(*) from ops_slow where at >= today),
              'top', (select jsonb_agg(x) from (select route, count(*) c, round(avg(ms)) av from ops_slow where at >= today group by 1 order by 2 desc limit 3) x)),
    'hours', (select jsonb_object_agg(chk, a) from (select chk, jsonb_agg(jsonb_build_array(hr, state) order by hr) a from ops_hours where hr > now() - interval '24 hours' group by chk) h),
    'issues', (select coalesce(jsonb_agg(jsonb_set(to_jsonb(i) - 'fp' - 'alerted_at', '{detail}', to_jsonb(left(coalesce(i.detail, ''), 2500))) order by
                 case i.status when 'open' then 0 when 'watching' then 1 when 'muted' then 2 else 3 end,
                 array_position(array['crit', 'high', 'med', 'low'], i.sev), i.last_at desc), '[]'::jsonb)
                 from (select * from ops_issues where status in ('open', 'watching', 'muted') or coalesce(fixed_at, last_at) > now() - interval '7 days'
                        order by last_at desc limit 100) i)
  ) into res;
  return res;
end $$;
revoke all on function public.ops_snapshot() from public, anon, authenticated;

-- the page's buttons: 👀 watching · 🔕 mute N days · ✓ fixed · ↺ open again
create or replace function public.ops_set(p_id bigint, p_status text, p_days int default 7) returns text
language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('open', 'watching', 'muted', 'fixed') then return 'bad status'; end if;
  update ops_issues set status = p_status,
         muted_until = case when p_status = 'muted' then now() + make_interval(days => greatest(1, least(90, coalesce(p_days, 7)))) end,
         fixed_at = case when p_status = 'fixed' then now() end,
         alerted_at = case when p_status = 'open' then null else alerted_at end
   where id = p_id;
  return case when found then 'ok' else 'not found' end;
end $$;
revoke all on function public.ops_set(bigint, text, int) from public, anon, authenticated;

-- every minute
do $$ begin
  perform cron.unschedule('crm-watchtower') where exists (select 1 from cron.job where jobname = 'crm-watchtower');
  perform cron.schedule('crm-watchtower', '* * * * *', 'select public.ops_tick()');
end $$;
