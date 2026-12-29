-- =====================================================================
--  225 · Developer Panel — Watchtower grown up: every app the developer has built, each on its own page.
--   · ops_apps          one row per app (this CRM is the first; its problems still come from ops_issues, migration 173)
--   · ops_app_issues    errors, bugs, glitches, slow pages and downtime of the other apps (sent by pulse.js → the
--                       edge function dev-ingest → dev_ingest) — same problem again → its count goes up
--   · ops_app_bills     monthly / quarterly / yearly renewals: the bill is made by itself 10 days before, the developer
--                       is reminded, a payment closes it and the next one follows
--   Shown OUTSIDE the CRM in the owner's private Claude page (select public.dev_snapshot()), like Watchtower.
--   Nothing here can be read or run from the CRM (no policies, no grants); reminders go only to ops_dev.owner_id.
--   ops_* tables are never in the backup files (backup_tables, migration 173).
-- =====================================================================

create table if not exists public.ops_dev (
  id          smallint primary key default 1 check (id = 1),
  owner_id    uuid,                                  -- whose bell / phone gets the reminders (set by hand, not in this file)
  biz_name    text, biz_phone text, biz_email text, biz_address text,
  upi         text, bank text, bill_note text,
  bill_prefix text not null default 'DEV',
  bill_seq    int not null default 0
);
insert into public.ops_dev(id) values (1) on conflict do nothing;

create table if not exists public.ops_apps (
  id          bigserial primary key,
  slug        text not null unique,
  name        text not null,
  about       text,
  kind        text not null default 'web' check (kind in ('web', 'mobile', 'desktop', 'server')),
  status      text not null default 'live' check (status in ('live', 'building', 'paused', 'ended')),
  url         text,
  repo        text,
  is_crm      boolean not null default false,
  key         text not null unique default 'dp_' || replace(gen_random_uuid()::text, '-', ''),   -- write-only: may send problems, can read nothing
  client      text, contact text, phone text, email text,
  notes       text,
  created_at  timestamptz not null default now(),
  -- signals
  watch       boolean not null default true,         -- open the website every 5 minutes?
  probe_id    bigint, probe_at timestamptz, site_code int, site_ms int, site_at timestamptz, site_fails int not null default 0,
  last_seen   timestamptz, version text,
  -- renewal
  bill_on     boolean not null default false,
  cycle       int not null default 1 check (cycle in (1, 3, 6, 12)),
  fee         numeric(12, 2) not null default 0 check (fee >= 0),
  next_due    date,                                  -- the next bill that does not exist yet
  due_day     int,                                   -- 31 stays "last day of the month"
  remind_days int not null default 7 check (remind_days between 1 and 10),
  grace_days  int not null default 5 check (grace_days between 0 and 60),
  notice_on   boolean not null default false         -- show "renewal is due" inside the app
);
create table if not exists public.ops_app_issues (
  id          bigserial primary key,
  app_id      bigint not null references public.ops_apps(id) on delete cascade,
  fp          text not null,
  kind        text not null check (kind in ('error', 'bug', 'glitch', 'slow', 'down')),
  sev         text not null default 'med' check (sev in ('crit', 'high', 'med', 'low')),
  title       text not null, detail text, place text, version text, ua text,
  n           int not null default 1,
  who         text[] not null default '{}',          -- random device ids, at most 200: how many people it hit
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now(),
  status      text not null default 'open' check (status in ('open', 'watching', 'muted', 'fixed', 'auto')),
  muted_until timestamptz, fixed_at timestamptz, alerted_at timestamptz,
  reopened    int not null default 0,                -- came back after it was marked fixed
  state       boolean not null default false,        -- a condition (site down): closes itself when it clears
  unique (app_id, fp)
);
create index if not exists ops_app_issues_last_idx on public.ops_app_issues(app_id, last_at desc);
create table if not exists public.ops_app_days (     -- one row per app per day (India time)
  app_id bigint not null references public.ops_apps(id) on delete cascade,
  day    date not null,
  opens  int not null default 0, errors int not null default 0, bugs int not null default 0, glitches int not null default 0, slow int not null default 0,
  up_ok  int not null default 0, up_bad int not null default 0,
  primary key (app_id, day)
);
create table if not exists public.ops_app_hours (    -- the hour squares: 0 ok · 1 problem · 2 down
  app_id bigint not null references public.ops_apps(id) on delete cascade,
  hr     timestamptz not null,
  state  smallint not null default 0,
  n      int not null default 0,                     -- messages taken this hour (the limit)
  primary key (app_id, hr)
);
create table if not exists public.ops_app_seen (     -- which devices opened the app that day
  app_id bigint not null references public.ops_apps(id) on delete cascade,
  day    date not null, sid text not null,
  primary key (app_id, day, sid)
);
create table if not exists public.ops_app_bills (
  id          bigserial primary key,
  app_id      bigint not null references public.ops_apps(id) on delete restrict,
  no          text not null unique,
  due         date not null, period_to date not null,
  amount      numeric(12, 2) not null check (amount >= 0),
  paid        numeric(12, 2) not null default 0,
  status      text not null default 'open' check (status in ('open', 'paid', 'waived')),
  payments    jsonb not null default '[]',           -- [{on, amount, mode, ref}]
  reminders   jsonb not null default '[]',           -- [{at, by}]
  note        text,
  pinged_on   date,
  created_at  timestamptz not null default now(),
  unique (app_id, due)
);
do $$ declare t text; begin
  foreach t in array array['ops_dev', 'ops_apps', 'ops_app_issues', 'ops_app_days', 'ops_app_hours', 'ops_app_seen', 'ops_app_bills'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

insert into public.ops_apps(slug, name, about, url, repo, is_crm, watch)
select 'genesis-nova', 'Genesis Nova CRM', 'Sales CRM: leads, quotations, OBF, orders, renewals, HR', st.site_url, 'humansnot332-pixel/GENESIS-NOVA', true, false
  from public.ops_state st where st.id = 1 on conflict (slug) do nothing;

-- ---------------------------------------------------------------- small helpers
create or replace function public.dev_today() returns date language sql stable set search_path = public as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- no private data in the panel: mail ids, phone / card numbers, tokens and link parameters are blanked before anything is stored
create or replace function public.dev_clean(t text, p_len int default 500) returns text language sql immutable set search_path = public as $$
  select left(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(t, ''),
    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g'),
    '\?[^\s"''<>):]*', '', 'g'),
    '[A-Za-z0-9_-]{32,}(\.[A-Za-z0-9_-]+)*', '[id]', 'g'),
    '\+?\d[\d -]{7,}\d', '[number]', 'g'), p_len)
$$;

-- a month later on the same day; the 31st becomes the last day of a short month and goes back to the 31st after it
create or replace function public.dev_step(p_from date, p_months int, p_day int) returns date language sql immutable set search_path = public as $$
  select (m + (least(coalesce(p_day, extract(day from p_from)::int), extract(day from m + interval '1 month' - interval '1 day')::int) - 1))::date
    from (select (date_trunc('month', p_from) + make_interval(months => p_months))::date m) x
$$;

create or replace function public.dev_ping(p_title text, p_body text) returns void language sql security definer set search_path = public as $$
  insert into notifications(user_id, kind, title, body, link)
  select d.owner_id, 'system', left(p_title, 120), left(p_body, 300), '#/dashboard'
    from ops_dev d join profiles p on p.id = d.owner_id and p.active where d.id = 1
$$;

-- ---------------------------------------------------------------- note / clear one problem of an app
create or replace function public.dev_note(p_app bigint, p_fp text, p_kind text, p_sev text, p_title text, p_detail text default null, p_place text default null,
  p_ver text default null, p_ua text default null, p_sid text default null, p_inc int default 1, p_state boolean default false) returns bigint
language plpgsql security definer set search_path = public as $$
declare r ops_app_issues; v_name text; was text; ranks text[] := array['low', 'med', 'high', 'crit']; s text := p_sev; v_who text[];
begin
  select * into r from ops_app_issues where app_id = p_app and fp = p_fp for update;
  if not found then
    if not p_state and (select count(*) from ops_app_issues where app_id = p_app and first_at > now() - interval '24 hours') >= 100 then return null; end if;   -- a flood: counted per day, not listed
    insert into ops_app_issues(app_id, fp, kind, sev, title, detail, place, version, ua, n, who, state)
    values (p_app, p_fp, p_kind, s, left(p_title, 200), left(p_detail, 4000), left(p_place, 120), left(p_ver, 40), left(p_ua, 200), greatest(1, p_inc),
            case when p_sid is null then '{}'::text[] else array[p_sid] end, p_state)
    on conflict (app_id, fp) do update set n = ops_app_issues.n + excluded.n, last_at = now()
    returning * into r;
  else
    was := r.status;
    if was in ('fixed', 'auto') and not p_state and r.fixed_at > now() - interval '10 minutes' then return r.id; end if;   -- the old copy is still open somewhere
    v_who := case when was in ('fixed', 'auto') then '{}'::text[] else r.who end;
    if p_sid is not null and not (p_sid = any(v_who)) and cardinality(v_who) < 200 then v_who := v_who || p_sid; end if;
    if p_kind in ('error', 'bug') and cardinality(v_who) >= 3 and s = 'med' then s := 'high'; end if;       -- three people or more: not one odd phone
    update ops_app_issues set
      n = case when was in ('fixed', 'auto') then greatest(1, p_inc) else n + greatest(0, p_inc) end, last_at = now(), who = v_who,
      sev = case when array_position(ranks, s) > array_position(ranks, sev) then s else sev end,
      title = left(p_title, 200), detail = coalesce(left(p_detail, 4000), detail), place = coalesce(left(p_place, 120), place),
      version = coalesce(left(p_ver, 40), version), ua = coalesce(left(p_ua, 200), ua),
      status = case when was in ('fixed', 'auto') then 'open' when was = 'muted' and coalesce(muted_until, now()) <= now() then 'open' else was end,
      reopened = reopened + case when was = 'fixed' then 1 else 0 end,
      first_at = case when was in ('fixed', 'auto') then now() else first_at end,
      fixed_at = case when was in ('fixed', 'auto') then null else fixed_at end
     where id = r.id returning * into r;
  end if;
  -- the developer's bell + phone: high / critical only, once in 6 hours per problem, at most 5 an hour per app
  if r.sev in ('crit', 'high') and r.status = 'open' and coalesce(r.alerted_at, '-infinity') < now() - interval '6 hours'
     and (select count(*) from ops_app_issues where app_id = p_app and alerted_at > now() - interval '1 hour') < 5 then
    select name into v_name from ops_apps where id = p_app;
    perform dev_ping('🛰️ ' || v_name || ': ' || left(r.title, 80), case r.sev when 'crit' then 'Critical' else 'High' end || coalesce(' · ' || r.place, '') || ' — open the Developer Panel in Claude; a fix prompt is ready there.');
    update ops_app_issues set alerted_at = now() where id = r.id;
  end if;
  return r.id;
end $$;

-- ---------------------------------------------------------------- what an app sends (through the edge function dev-ingest only)
--  { s: device id, v: version, o: 1 when the app was opened, ua, e: [{ t: error|bug|glitch|slow, m, d, p, n, f: 1 = the app did not open }] }
create or replace function public.dev_ingest(p_key text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a ops_apps; e jsonb; k text; m text; pl text; inc int; v_day date := dev_today(); v_hr timestamptz := date_trunc('hour', now()); used int; b ops_app_bills; bz text;
  sid text := nullif(left(regexp_replace(coalesce(p->>'s', ''), '[^A-Za-z0-9]', '', 'g'), 24), ''); ver text := nullif(left(regexp_replace(coalesce(p->>'v', ''), '[^A-Za-z0-9._ -]', '', 'g'), 40), '');
  ua text := nullif(left(coalesce(p->>'ua', ''), 200), ''); c_err int := 0; c_bug int := 0; c_gl int := 0; c_slow int := 0; opened int := case when p->>'o' = '1' then 1 else 0 end;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return '{"ok":false}'; end if;
  select * into a from ops_apps where key = p_key and status <> 'ended' and not is_crm;
  if not found then return '{"ok":false}'; end if;
  insert into ops_app_hours(app_id, hr, n) values (a.id, v_hr, 1) on conflict (app_id, hr) do update set n = ops_app_hours.n + 1 returning n into used;
  if used > 1200 then return '{"ok":false,"wait":true}'; end if;

  for e in select x from jsonb_array_elements(case when jsonb_typeof(p->'e') = 'array' then p->'e' else '[]'::jsonb end) with ordinality q(x, i) where i <= 20 and jsonb_typeof(x) = 'object' loop
    k := e->>'t'; m := btrim(dev_clean(e->>'m', 300)); pl := nullif(btrim(dev_clean(e->>'p', 100)), '');
    continue when k is null or k not in ('error', 'bug', 'glitch', 'slow') or m = '';
    inc := case when coalesce(e->>'n', '') ~ '^\d{1,3}$' then least(greatest((e->>'n')::int, 1), 100) else 1 end;
    perform dev_note(a.id, md5(k || '|' || case when k = 'slow' then coalesce(pl, '') else regexp_replace(lower(left(m, 160)), '\d+', '#', 'g') end), k,
      case when e->>'f' = '1' then 'high' when k in ('error', 'bug') then 'med' else 'low' end, m, nullif(dev_clean(e->>'d', 3000), ''), pl, ver, ua, sid, inc);
    case k when 'error' then c_err := c_err + inc; when 'bug' then c_bug := c_bug + inc; when 'glitch' then c_gl := c_gl + inc; else c_slow := c_slow + inc; end case;
  end loop;

  insert into ops_app_days(app_id, day, opens, errors, bugs, glitches, slow) values (a.id, v_day, opened, c_err, c_bug, c_gl, c_slow)
  on conflict (app_id, day) do update set opens = ops_app_days.opens + excluded.opens, errors = ops_app_days.errors + excluded.errors, bugs = ops_app_days.bugs + excluded.bugs,
    glitches = ops_app_days.glitches + excluded.glitches, slow = ops_app_days.slow + excluded.slow;
  if c_err + c_bug > 0 then update ops_app_hours set state = greatest(state, 1) where app_id = a.id and hr = v_hr; end if;
  if sid is not null and (select count(*) from ops_app_seen where app_id = a.id and day = v_day) < 5000 then
    insert into ops_app_seen(app_id, day, sid) values (a.id, v_day, sid) on conflict do nothing;
  end if;
  update ops_apps set last_seen = now(), version = coalesce(ver, version) where id = a.id;

  if a.notice_on and opened = 1 then
    select * into b from ops_app_bills where app_id = a.id and status = 'open' and due <= v_day + 3 order by due limit 1;
    if found then
      select biz_name into bz from ops_dev where id = 1;
      return jsonb_build_object('ok', true, 'notice', case when b.due < v_day then 'Subscription renewal was due on ' else 'Subscription renewal is due on ' end || to_char(b.due, 'FMDD Mon YYYY')
        || '. Please contact ' || coalesce(nullif(bz, ''), 'your software provider') || '.');
    end if;
  end if;
  return '{"ok":true}';
end $$;

-- ---------------------------------------------------------------- every 5 minutes: is each website open?
create or replace function public.dev_tick() returns text
language plpgsql security definer set search_path = public as $$
declare a ops_apps; v_code int; v_err text; v_to boolean; v_at timestamptz; v_day date := dev_today(); v_hr timestamptz := date_trunc('hour', now()); up boolean; r ops_app_issues; got int := 0;
begin
  for a in select * from ops_apps where not is_crm and watch and status = 'live' and url ~* '^https?://' order by id for update loop
    if a.probe_id is not null then
      select status_code, error_msg, timed_out, created into v_code, v_err, v_to, v_at from net._http_response where id = a.probe_id;
      if found or a.probe_at < now() - interval '3 minutes' then
        up := coalesce(v_code, 0) between 200 and 399 or coalesce(v_code, 0) in (401, 403, 405);   -- "sign in first" still means it is up
        update ops_apps set site_code = v_code, site_at = now(), site_fails = case when up then 0 else site_fails + 1 end,
               site_ms = case when up then greatest(1, round(extract(epoch from v_at - a.probe_at) * 1000)) else site_ms end where id = a.id;
        insert into ops_app_days(app_id, day, up_ok, up_bad) values (a.id, v_day, up::int, (not up)::int)
        on conflict (app_id, day) do update set up_ok = ops_app_days.up_ok + excluded.up_ok, up_bad = ops_app_days.up_bad + excluded.up_bad;
        insert into ops_app_hours(app_id, hr, state) values (a.id, v_hr, case when up then 0 when a.site_fails + 1 >= 2 then 2 else 1 end)
        on conflict (app_id, hr) do update set state = greatest(ops_app_hours.state, excluded.state);
        if up then
          update ops_app_issues set status = 'auto', fixed_at = now() where app_id = a.id and fp = 'site:down' and status in ('open', 'watching') returning * into r;
          if found then perform dev_ping('✅ ' || a.name || ' is back', 'The website opens again. It was down for about ' || greatest(1, round(extract(epoch from now() - r.first_at) / 60)) || ' minutes.'); end if;
        elsif a.site_fails + 1 >= 2 then            -- two misses in a row = down
          perform dev_note(a.id, 'site:down', 'down', 'crit', a.name || ' does not open',
            coalesce('HTTP ' || v_code, 'No answer') || coalesce(' · ' || v_err, '') || case when v_to then ' · timeout' else '' end || E'\nURL: ' || a.url, 'website', null, null, null, 1, true);
        end if;
      end if;
    end if;
    update ops_apps set probe_id = net.http_get(url := a.url, timeout_milliseconds := 15000), probe_at = now() where id = a.id;
    got := got + 1;
  end loop;
  if extract(minute from now()) < 5 then            -- housekeeping, once an hour
    delete from ops_app_hours where hr < now() - interval '3 days';
    delete from ops_app_seen where day < v_day - 40;
    delete from ops_app_days where day < v_day - 400;
    delete from ops_app_issues where status in ('fixed', 'auto') and coalesce(fixed_at, last_at) < now() - interval '60 days';
  end if;
  return got || ' checked';
end $$;

-- ---------------------------------------------------------------- renewals: make the bills, remind the developer
create or replace function public.dev_make_bills(p_app bigint default null) returns int
language plpgsql security definer set search_path = public as $$
declare a ops_apps; v_to date; seq int; pre text; made int := 0; i int;
begin
  for a in select * from ops_apps where bill_on and fee > 0 and next_due is not null and status in ('live', 'building') and (p_app is null or id = p_app) order by id for update loop
    i := 0;
    while a.next_due <= dev_today() + 10 and i < 24 loop
      v_to := dev_step(a.next_due, a.cycle, a.due_day);
      if not exists (select 1 from ops_app_bills where app_id = a.id and due = a.next_due) then
        update ops_dev set bill_seq = bill_seq + 1 where id = 1 returning bill_seq, bill_prefix into seq, pre;
        insert into ops_app_bills(app_id, no, due, period_to, amount) values (a.id, pre || '-' || lpad(seq::text, 4, '0'), a.next_due, v_to - 1, a.fee);
        made := made + 1;
      end if;
      a.next_due := v_to; i := i + 1;
    end loop;
    update ops_apps set next_due = a.next_due where id = a.id;
  end loop;
  return made;
end $$;

create or replace function public.dev_bills_daily() returns text
language plpgsql security definer set search_path = public as $$
declare r record; v_day date := dev_today(); d int; amt text; sent int := 0;
begin
  perform dev_make_bills();
  for r in select b.*, a.name, a.client, a.remind_days, a.grace_days from ops_app_bills b join ops_apps a on a.id = b.app_id
            where b.status = 'open' and b.due <= v_day + 10 and b.pinged_on is distinct from v_day order by b.due loop
    d := r.due - v_day; amt := 'Rs. ' || to_char(r.amount - r.paid, 'FM99,99,99,990.00');
    continue when not (d in (r.remind_days, 3, 1, 0) or d = -r.grace_days or (d < 0 and d % 3 = 0));
    perform dev_ping(case when d > 0 then '💳 ' || r.name || ' renews in ' || d || case when d = 1 then ' day' else ' days' end
                          when d = 0 then '💳 ' || r.name || ' renews today'
                          else '⏰ ' || r.name || ' renewal is ' || (-d) || case when d = -1 then ' day' else ' days' end || ' late' end,
      amt || coalesce(' · ' || nullif(r.client, ''), '') || case when d = -r.grace_days and d < 0 then ' · the extra days are over, decide what to do' when d < 0 then ' · call the client' else ' · the reminder is ready to send' end || ' — Developer Panel → Renewals.');
    update ops_app_bills set pinged_on = v_day where id = r.id; sent := sent + 1;
  end loop;
  return sent || ' reminders';
end $$;

-- ---------------------------------------------------------------- the page's buttons
create or replace function public.dev_app_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a ops_apps; v_id bigint; v_name text := btrim(coalesce(p->>'name', '')); v_url text := nullif(btrim(coalesce(p->>'url', '')), ''); sl text; base text; i int := 1;
  v_due date; v_fee numeric; v_cyc int; v_on boolean; shown date; st text := coalesce(nullif(p->>'status', ''), 'live');
begin
  v_id := nullif(p->>'id', '')::bigint; v_due := nullif(p->>'due', '')::date; v_fee := coalesce(nullif(p->>'fee', '')::numeric, 0);
  v_cyc := coalesce(nullif(p->>'cycle', '')::int, 1); v_on := coalesce((p->>'bill_on')::boolean, false);
  if v_name = '' then return '{"error":"Enter the app name"}'; end if;
  if v_url is not null and v_url !~* '^https?://[^\s/]+\.[^\s]+$' then return '{"error":"The link must start with https://"}'; end if;
  if v_on and v_fee <= 0 then return '{"error":"Enter the renewal amount"}'; end if;
  if v_on and v_due is null then return '{"error":"Enter the next renewal date"}'; end if;
  if v_on and v_due < dev_today() - 366 then return '{"error":"The renewal date is more than a year old"}'; end if;
  if v_id is null then
    if exists (select 1 from ops_apps where lower(name) = lower(v_name)) then return '{"error":"An app with this name is already here"}'; end if;
    base := coalesce(nullif(btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'app'); base := left(base, 40); sl := base;
    while exists (select 1 from ops_apps where slug = sl) loop i := i + 1; sl := base || '-' || i; end loop;
    insert into ops_apps(slug, name) values (sl, v_name) returning * into a;
  else
    select * into a from ops_apps where id = v_id for update;
    if not found then return '{"error":"App not found"}'; end if;
    if exists (select 1 from ops_apps where lower(name) = lower(v_name) and id <> v_id) then return '{"error":"An app with this name is already here"}'; end if;
  end if;
  update ops_apps set name = left(v_name, 80), about = nullif(left(btrim(coalesce(p->>'about', '')), 200), ''), kind = coalesce(nullif(p->>'kind', ''), 'web'),
    status = case when is_crm then 'live' else st end, url = left(v_url, 300), repo = nullif(left(btrim(coalesce(p->>'repo', '')), 200), ''),
    watch = case when is_crm then false else coalesce((p->>'watch')::boolean, true) end,
    client = nullif(left(btrim(coalesce(p->>'client', '')), 120), ''), contact = nullif(left(btrim(coalesce(p->>'contact', '')), 80), ''), phone = nullif(left(btrim(coalesce(p->>'phone', '')), 30), ''),
    email = nullif(left(btrim(coalesce(p->>'email', '')), 120), ''), notes = nullif(left(btrim(coalesce(p->>'notes', '')), 2000), ''),
    probe_id = case when url is distinct from v_url then null else probe_id end, site_fails = case when url is distinct from v_url then 0 else site_fails end,
    bill_on = v_on, cycle = v_cyc, fee = round(v_fee, 2), remind_days = coalesce(nullif(p->>'remind_days', '')::int, 7), grace_days = coalesce(nullif(p->>'grace_days', '')::int, 5), notice_on = coalesce((p->>'notice_on')::boolean, false)
   where id = a.id;
  -- the date the page showed = the earliest bill not yet due, else the next one to be made
  shown := coalesce((select min(due) from ops_app_bills where app_id = a.id and status = 'open' and due >= dev_today()), a.next_due);
  if not v_on or st in ('ended', 'paused') then
    delete from ops_app_bills where app_id = a.id and status = 'open' and paid = 0 and due > dev_today();
    if v_on then update ops_apps set next_due = coalesce(v_due, next_due), due_day = coalesce(extract(day from v_due)::int, due_day) where id = a.id;
    else update ops_apps set next_due = null, due_day = null where id = a.id; end if;
  elsif v_due is distinct from shown or v_cyc <> a.cycle then
    delete from ops_app_bills where app_id = a.id and status = 'open' and paid = 0 and due >= least(v_due, dev_today());
    update ops_apps set next_due = v_due, due_day = extract(day from v_due)::int where id = a.id;
  else
    update ops_app_bills set amount = round(v_fee, 2) where app_id = a.id and status = 'open' and paid = 0 and due >= dev_today();   -- a new price: bills not yet due follow it
  end if;
  if v_on then perform dev_make_bills(a.id); end if;
  return jsonb_build_object('id', a.id, 'slug', a.slug);
exception when check_violation or invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range then return jsonb_build_object('error', 'Check the values: ' || left(sqlerrm, 120));
end $$;

create or replace function public.dev_app_delete(p_id bigint) returns text language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from ops_apps where id = p_id and is_crm) then return 'The CRM cannot be removed'; end if;
  if exists (select 1 from ops_app_bills where app_id = p_id and paid > 0) then return 'This app has payments. Set its status to Ended instead, so the record stays.'; end if;
  delete from ops_app_bills where app_id = p_id; delete from ops_apps where id = p_id;
  return case when found then 'ok' else 'not found' end;
end $$;

create or replace function public.dev_key_new(p_id bigint) returns text language sql security definer set search_path = public as $$
  update ops_apps set key = 'dp_' || replace(gen_random_uuid()::text, '-', '') where id = p_id returning 'ok' $$;

create or replace function public.dev_issue_set(p_id bigint, p_status text, p_days int default 7) returns text language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('open', 'watching', 'muted', 'fixed') then return 'bad status'; end if;
  update ops_app_issues set status = p_status, muted_until = case when p_status = 'muted' then now() + make_interval(days => greatest(1, least(90, coalesce(p_days, 7)))) end,
         fixed_at = case when p_status = 'fixed' then now() end, alerted_at = case when p_status = 'open' then null else alerted_at end where id = p_id;
  return case when found then 'ok' else 'not found' end;
end $$;

create or replace function public.dev_bill_pay(p_id bigint, p_amount numeric, p_mode text, p_ref text default null, p_on date default null) returns text
language plpgsql security definer set search_path = public as $$
declare b ops_app_bills; v numeric := round(p_amount, 2);
begin
  select * into b from ops_app_bills where id = p_id for update;
  if not found then return 'Bill not found'; end if;
  if b.status <> 'open' then return 'This bill is already closed'; end if;
  if v is null or v <= 0 then return 'Enter the amount received'; end if;
  if v > b.amount - b.paid then return 'That is more than the balance of Rs. ' || (b.amount - b.paid); end if;
  if coalesce(p_on, dev_today()) > dev_today() then return 'The payment date is in the future'; end if;
  update ops_app_bills set paid = paid + v, status = case when paid + v >= amount then 'paid' else 'open' end,
         payments = payments || jsonb_build_array(jsonb_build_object('on', coalesce(p_on, dev_today()), 'amount', v, 'mode', left(coalesce(nullif(p_mode, ''), 'UPI'), 20), 'ref', nullif(left(btrim(coalesce(p_ref, '')), 80), ''))) where id = p_id;
  return 'ok';
end $$;

create or replace function public.dev_bill_unpay(p_id bigint) returns text language plpgsql security definer set search_path = public as $$
declare b ops_app_bills;
begin
  select * into b from ops_app_bills where id = p_id for update;
  if not found or jsonb_array_length(b.payments) = 0 then return 'No payment to take back'; end if;
  update ops_app_bills set paid = paid - (b.payments->-1->>'amount')::numeric, payments = b.payments - (-1), status = 'open' where id = p_id;
  return 'ok';
end $$;

create or replace function public.dev_bill_mark(p_id bigint, p_what text, p_note text default null) returns text language plpgsql security definer set search_path = public as $$
begin
  if p_what = 'waived' then update ops_app_bills set status = 'waived', note = nullif(left(btrim(coalesce(p_note, '')), 200), '') where id = p_id and status = 'open' and paid = 0;
  elsif p_what = 'open' then update ops_app_bills set status = 'open', note = null where id = p_id and status = 'waived';
  elsif p_what in ('WhatsApp', 'Email', 'Copied', 'Call') then update ops_app_bills set reminders = reminders || jsonb_build_array(jsonb_build_object('at', now(), 'by', p_what)) where id = p_id and status = 'open';
  else return 'bad action'; end if;
  return case when found then 'ok' else 'Nothing changed: this bill is closed or part paid' end;
end $$;

create or replace function public.dev_settings_save(p jsonb) returns text language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p->>'bill_prefix', '') !~ '^[A-Za-z0-9/-]{1,10}$' then return 'Bill prefix: letters and numbers only, up to 10'; end if;
  if coalesce(p->>'upi', '') <> '' and p->>'upi' !~ '^[A-Za-z0-9._-]{2,}@[A-Za-z0-9.-]{2,}$' then return 'Check the UPI ID (example: name@bank)'; end if;
  update ops_dev set biz_name = nullif(left(btrim(p->>'biz_name'), 80), ''), biz_phone = nullif(left(btrim(p->>'biz_phone'), 30), ''), biz_email = nullif(left(btrim(p->>'biz_email'), 120), ''), biz_address = nullif(left(btrim(p->>'biz_address'), 300), ''),
         upi = nullif(btrim(p->>'upi'), ''), bank = nullif(left(btrim(p->>'bank'), 300), ''), bill_note = nullif(left(btrim(p->>'bill_note'), 300), ''), bill_prefix = upper(p->>'bill_prefix') where id = 1;
  return 'ok';
end $$;

-- ---------------------------------------------------------------- what the page shows (one call)
create or replace function public.dev_snapshot() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_day date := dev_today(); hr0 timestamptz := date_trunc('hour', now()) - interval '23 hours'; res jsonb;
begin
  with crm_days as (
    select d::date as day,
           (select coalesce(sum(n), 0) from client_errors where last_at >= (d::date::timestamp at time zone 'Asia/Kolkata') and last_at < ((d::date + 1)::timestamp at time zone 'Asia/Kolkata')) errors,
           (select count(*) from ops_slow where at >= (d::date::timestamp at time zone 'Asia/Kolkata') and at < ((d::date + 1)::timestamp at time zone 'Asia/Kolkata')) slow
      from generate_series(v_day - 13, v_day, interval '1 day') d
  )
  select jsonb_build_object('now', now(), 'today', v_day,
    'dev', (select to_jsonb(d) - 'id' - 'owner_id' || jsonb_build_object('alerts', d.owner_id is not null) from ops_dev d where id = 1),
    'apps', (select coalesce(jsonb_agg(to_jsonb(a) - 'probe_id' - 'probe_at' - 'due_day' || jsonb_build_object(
        'devices', case when a.is_crm then (select count(*) from profiles where last_seen >= (v_day::timestamp at time zone 'Asia/Kolkata')) else (select count(*) from ops_app_seen s where s.app_id = a.id and s.day = v_day) end,
        'days', case when a.is_crm then (select jsonb_agg(jsonb_build_object('day', c.day, 'errors', c.errors, 'bugs', 0, 'glitches', 0, 'slow', c.slow) order by c.day) from crm_days c)
                     else (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'errors', d.errors, 'bugs', d.bugs, 'glitches', d.glitches, 'slow', d.slow, 'opens', d.opens, 'ok', d.up_ok, 'bad', d.up_bad) order by d.day), '[]') from ops_app_days d where d.app_id = a.id and d.day > v_day - 30) end,
        'hours', case when a.is_crm then (select coalesce(jsonb_agg(jsonb_build_array(h.hr, h.s) order by h.hr), '[]') from (select hr, max(state) s from ops_hours where hr >= hr0 group by hr) h)
                      else (select coalesce(jsonb_agg(jsonb_build_array(h.hr, h.state) order by h.hr), '[]') from ops_app_hours h where h.app_id = a.id and h.hr >= hr0) end,
        'due', coalesce((select min(b.due) from ops_app_bills b where b.app_id = a.id and b.status = 'open' and b.due >= v_day), a.next_due))
      order by a.is_crm desc, a.status = 'ended', a.created_at), '[]') from ops_apps a),
    'issues', (select coalesce(jsonb_agg(to_jsonb(i) - 'fp' - 'who' - 'alerted_at' - 'state' || jsonb_build_object('people', cardinality(i.who), 'detail', left(coalesce(i.detail, ''), 2500)) order by i.last_at desc), '[]')
                 from (select * from ops_app_issues where status in ('open', 'watching', 'muted') or coalesce(fixed_at, last_at) > now() - interval '30 days' order by status in ('open', 'watching') desc, last_at desc limit 200) i),
    'bills', (select coalesce(jsonb_agg(to_jsonb(b) - 'pinged_on' order by b.due desc, b.id desc), '[]') from (select * from ops_app_bills order by status = 'open' desc, due desc limit 300) b)
  ) into res;
  return res;
end $$;

-- only the owner's connector (postgres) and, for one function, the edge function (service role)
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('dev_today', 'dev_clean', 'dev_step', 'dev_ping', 'dev_note', 'dev_ingest', 'dev_tick', 'dev_make_bills', 'dev_bills_daily', 'dev_app_save', 'dev_app_delete', 'dev_key_new',
                              'dev_issue_set', 'dev_bill_pay', 'dev_bill_unpay', 'dev_bill_mark', 'dev_settings_save', 'dev_snapshot') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname = 'dev_ingest' then execute format('grant execute on function %s to service_role', f.sig); end if;
  end loop;
  perform cron.unschedule(jobname) from cron.job where jobname in ('dev-pulse', 'dev-bills');
  perform cron.schedule('dev-pulse', '*/5 * * * *', 'select public.dev_tick()');
  perform cron.schedule('dev-bills', '35 3 * * *', 'select public.dev_bills_daily()');      -- 9:05 in India
end $$;
