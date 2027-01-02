-- 256 · Login safety
--   1. 2-step login: password + the code from the phone (Supabase TOTP). The lock is HERE, not only on the screen: session_ok() — every rule and
--      every function already goes through it — says no to a login that has a second step but has not done it.
--      A device can be remembered for 30 days (the app asks for a login in every new tab); only the hash of its key is kept.
--   2. A login that was ended (signed out, password changed, removed by an Admin) is dead at once, not when its token runs out.
--   3. api_gate(): one door in front of every table and function of the API (PostgREST calls it before each request).
--   4. Logins nobody used for 3 days are closed; a right password without the code is reported to its owner; a new device is reported to the Admins.
--   Tables are named ops_% → never in the backup, no one can read them through the API.

create table if not exists public.ops_mfa_trust (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  label text check (length(label) <= 120),
  ip text check (length(ip) <= 45),
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);
create index if not exists ops_mfa_trust_user on public.ops_mfa_trust(user_id);
-- the logins that did their second step
create table if not exists public.ops_mfa_pass (
  session_id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  trust_id bigint,
  at timestamptz not null default now()
);
create index if not exists ops_mfa_pass_user on public.ops_mfa_pass(user_id);
alter table public.ops_mfa_trust enable row level security;
alter table public.ops_mfa_pass enable row level security;
revoke all on public.ops_mfa_trust, public.ops_mfa_pass from public, anon, authenticated;

-- must this person have the second step? settings.security = {"need2": "none" | "admins" | "all", "at": when it was switched on}
-- only for logins made after that moment: nobody is thrown out in the middle of work
create or replace function public.mfa_needed(p_user uuid, p_session uuid) returns boolean
language plpgsql stable security definer set search_path to 'public' as $$
declare v jsonb;
begin
  select value into v from settings where key = 'security';
  if v is null or coalesce(v->>'need2', 'none') not in ('admins', 'all') then return false; end if;
  if v->>'need2' = 'admins' and not exists (select 1 from profiles where id = p_user and role = 'admin') then return false; end if;
  return exists (select 1 from auth.sessions where id = p_session and created_at > coalesce((v->>'at')::timestamptz, '-infinity'));
end $$;
revoke all on function public.mfa_needed(uuid, uuid) from public, anon, authenticated;

create or replace function public.session_ok() returns boolean
language plpgsql stable security definer set search_path to 'public' as $$
declare s text := nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'session_id'; sid uuid; u uuid;
begin
  if s is null or s !~ '^[0-9a-fA-F-]{36}$' then return true; end if;          -- the server itself (cron, functions)
  sid := s::uuid;
  select x.user_id into u from auth.sessions x where x.id = sid;
  if u is null then return false; end if;                                        -- signed out / removed → this token is dead now
  if exists (select 1 from login_log l where l.session_id = sid and l.ended_at is not null) then return false; end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = u and f.status = 'verified') then
    return exists (select 1 from ops_mfa_pass p where p.session_id = sid and p.user_id = u)
      -- this very login is switching 2-step on right now: it has typed the code, mfa_on() follows in a moment. Without this a request
      -- from the background (badges, chat) in between was refused and the app signed itself out
      or exists (select 1 from auth.sessions x join auth.mfa_factors f on f.user_id = x.user_id
                 where x.id = sid and x.aal::text = 'aal2' and f.status = 'verified' and f.created_at > x.created_at and f.updated_at > now() - interval '1 minute');
  end if;
  return not mfa_needed(u, sid);
end $$;

-- where the request came from
create or replace function public.req_ip() returns text language sql stable set search_path to 'public' as $$
  select left(btrim(split_part(coalesce(h->>'cf-connecting-ip', h->>'x-forwarded-for', h->>'x-real-ip', ''), ',', 1)), 45)
  from (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb as h) x
$$;
revoke all on function public.req_ip() from public, anon, authenticated;

-- "may this login come in?" → ok | code (ask for the code) | setup (2-step must be set up first) | locked (too many wrong codes) | ended
create or replace function public.login_gate(p_trust text default null, p_remember boolean default false, p_label text default null) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare c jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb; u uuid := auth.uid();
  sid uuid; passed boolean; t bigint; k text;
begin
  if u is null then return jsonb_build_object('state', 'ended'); end if;
  begin sid := (c->>'session_id')::uuid; exception when others then sid := null; end;
  if sid is null or not exists (select 1 from auth.sessions where id = sid and user_id = u)
     or exists (select 1 from login_log where session_id = sid and ended_at is not null) then return jsonb_build_object('state', 'ended'); end if;
  if not exists (select 1 from auth.mfa_factors where user_id = u and status = 'verified') then
    return jsonb_build_object('state', case when mfa_needed(u, sid) then 'setup' else 'ok' end);
  end if;
  passed := exists (select 1 from ops_mfa_pass where session_id = sid and user_id = u);
  if c->>'aal' = 'aal2' then
    -- somebody guessing codes: after 10 wrong ones in an hour even a right one does not open the door
    if not passed and (select count(*) from auth.mfa_challenges m join auth.mfa_factors f on f.id = m.factor_id
        where f.user_id = u and m.verified_at is null and m.created_at > now() - interval '1 hour'
          and f.created_at < (select created_at from auth.sessions where id = sid)) >= 10 then          -- (typing mistakes while setting it up do not count)
      return jsonb_build_object('state', 'locked');
    end if;
    if p_remember then
      k := encode(gen_random_bytes(32), 'hex');
      insert into ops_mfa_trust(user_id, token_hash, label, ip) values (u, encode(digest(k, 'sha256'), 'hex'), left(nullif(btrim(p_label), ''), 120), req_ip()) returning id into t;
      delete from ops_mfa_trust where user_id = u and id not in (select id from ops_mfa_trust where user_id = u order by last_at desc, id desc limit 10);
    end if;
    insert into ops_mfa_pass(session_id, user_id, trust_id) values (sid, u, t) on conflict (session_id) do nothing;
    return jsonb_strip_nulls(jsonb_build_object('state', 'ok', 'trust', k));
  end if;
  if passed then return jsonb_build_object('state', 'ok'); end if;
  if p_trust ~ '^[0-9a-f]{64}$' then
    update ops_mfa_trust set last_at = now(), ip = req_ip() where user_id = u and token_hash = encode(digest(p_trust, 'sha256'), 'hex') and expires_at > now() returning id into t;
    if t is not null then
      insert into ops_mfa_pass(session_id, user_id, trust_id) values (sid, u, t) on conflict (session_id) do nothing;
      return jsonb_build_object('state', 'ok');
    end if;
  end if;
  return jsonb_build_object('state', 'code');
end $$;
revoke all on function public.login_gate(text, boolean, text) from public, anon;
grant execute on function public.login_gate(text, boolean, text) to authenticated;

-- 2-step was just switched on (this login has proved the code): every other login of mine ends, other devices ask for the code
create or replace function public.mfa_on(p_remember boolean default false, p_label text default null) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare u uuid := auth.uid(); r jsonb; sid uuid;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb->>'aal' is distinct from 'aal2'
     or not exists (select 1 from auth.mfa_factors where user_id = u and status = 'verified') then raise exception 'Pehle phone ka code daalo'; end if;
  r := login_gate(null, p_remember, p_label);
  if r->>'state' <> 'ok' then return r; end if;
  delete from ops_mfa_trust where user_id = u and token_hash is distinct from encode(digest(r->>'trust', 'sha256'), 'hex');
  sid := (current_setting('request.jwt.claims', true)::jsonb->>'session_id')::uuid;
  update login_log set ended_at = now() where user_id = u and session_id <> sid and ended_at is null;
  delete from auth.sessions where user_id = u and id <> sid;
  insert into notifications(user_id, kind, title, body, link) values (u, 'security', '🔐 2-step login chalu ho gaya', 'Ab password ke saath phone ka code bhi lagega. Aap nahi the? Turant Admin ko batao.', '#/dashboard');
  return r;
end $$;
revoke all on function public.mfa_on(boolean, text) from public, anon;
grant execute on function public.mfa_on(boolean, text) to authenticated;

-- after I removed it (Supabase wants the code for that)
create or replace function public.mfa_off() returns void
language plpgsql security definer set search_path to 'public' as $$
declare u uuid := auth.uid();
begin
  if not is_active() or exists (select 1 from auth.mfa_factors where user_id = u and status = 'verified') then return; end if;
  delete from ops_mfa_trust where user_id = u; delete from ops_mfa_pass where user_id = u;
  insert into notifications(user_id, kind, title, body, link) values (u, 'security', '🔓 2-step login band ho gaya', 'Ab sirf password se login hoga. Aap nahi the? Turant password badlo.', '#/dashboard');
end $$;
revoke all on function public.mfa_off() from public, anon;
grant execute on function public.mfa_off() to authenticated;

-- my own card in "My profile"
create or replace function public.mfa_state() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when public.is_active() then jsonb_build_object(
    'on', exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified'),
    'since', (select min(created_at) from auth.mfa_factors where user_id = auth.uid() and status = 'verified'),
    'need', coalesce((select value->>'need2' from settings where key = 'security'), 'none') = 'all'
         or (coalesce((select value->>'need2' from settings where key = 'security'), 'none') = 'admins' and public.is_admin()),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label, 'ip', t.ip, 'last_at', t.last_at, 'expires_at', t.expires_at) order by t.last_at desc)
      from ops_mfa_trust t where t.user_id = auth.uid() and t.expires_at > now()), '[]')) end
$$;
revoke all on function public.mfa_state() from public, anon;
grant execute on function public.mfa_state() to authenticated;

-- forget one remembered device (or all): it asks for the code again, and its open logins end
create or replace function public.mfa_forget(p_id bigint default null) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare u uuid := auth.uid(); n int; ids bigint[]; me_ uuid := nullif(current_setting('request.jwt.claims', true)::jsonb->>'session_id', '')::uuid;
begin
  if not is_active() then raise exception 'Permission denied'; end if;
  with d as (delete from ops_mfa_trust where user_id = u and (p_id is null or id = p_id) returning id) select array_agg(id), count(*) into ids, n from d;
  delete from auth.sessions s using ops_mfa_pass p where p.trust_id = any(ids) and p.user_id = u and s.id = p.session_id and s.id is distinct from me_;
  return n;
end $$;
revoke all on function public.mfa_forget(bigint) from public, anon;
grant execute on function public.mfa_forget(bigint) to authenticated;

-- Admins: who has it, and the rule for the team
create or replace function public.mfa_team() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_admin() then raise exception 'Permission denied'; end if;
  return jsonb_build_object('need', coalesce((select value->>'need2' from settings where key = 'security'), 'none'),
    'on', coalesce((select jsonb_object_agg(user_id, since) from (select user_id, min(created_at) since from auth.mfa_factors where status = 'verified' group by 1) x), '{}'));
end $$;
revoke all on function public.mfa_team() from public, anon;
grant execute on function public.mfa_team() to authenticated;

create or replace function public.mfa_policy(p_need text) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_admin() then raise exception 'Sirf Admin'; end if;
  if p_need is null or p_need not in ('none', 'admins', 'all') then raise exception 'Bad value'; end if;
  insert into settings(key, value) values ('security', jsonb_build_object('need2', p_need, 'at', now()))
    on conflict (key) do update set value = coalesce(settings.value, '{}') || excluded.value;
end $$;
revoke all on function public.mfa_policy(text) from public, anon;
grant execute on function public.mfa_policy(text) to authenticated;

-- phone lost: another Admin takes the second step off (never one's own: that needs the code)
create or replace function public.mfa_reset(p_user uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare who text := (select full_name from profiles where id = p_user); by_ text := (select full_name from profiles where id = auth.uid());
begin
  if not is_admin() then raise exception 'Sirf Admin'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'Apna 2-step yahan se nahi hatta — Mera profile se hatao, ya dusre Admin se bolo'; end if;
  delete from auth.mfa_factors where user_id = p_user;
  if not found then raise exception 'Is user ka 2-step chalu nahi hai'; end if;
  delete from ops_mfa_trust where user_id = p_user; delete from ops_mfa_pass where user_id = p_user;
  update login_log set ended_at = now() where user_id = p_user and ended_at is null;
  delete from auth.sessions where user_id = p_user;
  insert into notifications(user_id, kind, title, body, link)
    select p.id, 'security', '🔓 2-step hataya gaya: ' || coalesce(who, '?'), 'Kisne hataya: ' || coalesce(by_, '?') || '. Galat laga? Turant password badlo.', case when p.id = p_user then '#/dashboard' else '#/team' end
    from profiles p where p.active and (p.id = p_user or (p.role = 'admin' and p.id <> auth.uid()));
end $$;
revoke all on function public.mfa_reset(uuid) from public, anon;
grant execute on function public.mfa_reset(uuid) to authenticated;

-- ---- the one door of the API
create or replace function public.api_gate() returns void
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb->>'role' is distinct from 'authenticated' then return; end if;
  if coalesce(current_setting('request.path', true), '') ~ '/rpc/(login_gate|mfa_on|session_alive|pulse|log_client_error)$' then return; end if;      -- these answer for themselves
  if not session_ok() then raise sqlstate 'PT401' using message = 'Login khatam ho gaya — dobara login karo', hint = 'login_gate'; end if;
end $$;
revoke all on function public.api_gate() from public;
grant execute on function public.api_gate() to anon, authenticated, service_role;
alter role authenticator set pgrst.db_pre_request = 'public.api_gate';
notify pgrst, 'reload config';

-- files: the same door
drop policy if exists login_gate_files on storage.objects;
create policy login_gate_files on storage.objects as restrictive for all to authenticated using ((select public.session_ok()));

-- ---- a new device: its owner hears it (as before), and now the Admins too (at most one a day for a person)
create or replace function public.log_login(p_info jsonb DEFAULT '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare me uuid := auth.uid(); cl jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  hd jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb; sid uuid;
  k text := left(nullif(btrim(p_info->>'key'), ''), 64); fresh boolean; seen boolean; lab text; nm text;
begin
  if me is null or not public.is_active() then return jsonb_build_object('ok', false); end if;
  begin sid := (cl->>'session_id')::uuid; exception when others then sid := null; end;
  if sid is null then return jsonb_build_object('ok', false, 'reason', 'no_session'); end if;
  seen := k is not null and exists (select 1 from login_log where user_id = me and device_key = k);
  insert into login_log(user_id, session_id, device, os, browser, model, app, device_key, ip, ua)
  values (me, sid, left(p_info->>'device', 20), left(p_info->>'os', 40), left(p_info->>'browser', 40), left(p_info->>'model', 60),
          coalesce((p_info->>'app')::boolean, false), k, public.req_ip(), left(hd->>'user-agent', 300))
  on conflict (session_id) do update set last_at = now(), device = coalesce(login_log.device, excluded.device), os = coalesce(login_log.os, excluded.os),
    browser = coalesce(login_log.browser, excluded.browser), model = coalesce(login_log.model, excluded.model), app = login_log.app or excluded.app,
    device_key = coalesce(login_log.device_key, excluded.device_key)
  where login_log.ended_at is null
  returning (xmax = 0) into fresh;
  if coalesce(fresh, false) and k is not null and not seen and exists (select 1 from login_log where user_id = me and session_id <> sid) then
    lab := concat_ws(' · ', nullif(p_info->>'device', ''), nullif(concat_ws(' on ', nullif(p_info->>'browser', ''), nullif(p_info->>'os', '')), ''));
    insert into notifications(user_id, kind, title, body, link)
    values (me, 'security', '🔐 Naye device se login', coalesce(nullif(lab, ''), 'Naya device') || ' — aap nahi the? Turant password badlo aur Mera profile → Logins se us device ko bahar karo.', '#/dashboard');
    select full_name into nm from profiles where id = me;
    insert into notifications(user_id, kind, title, body, link)
    select p.id, 'security', '🔐 Naye device se login: ' || coalesce(nm, '?'), concat_ws(' · ', coalesce(nullif(lab, ''), 'Naya device'), 'IP ' || nullif(public.req_ip(), '')) || ' — galat lage to Team page → Logins se bahar karo.', '#/team'
    from profiles p where p.active and p.role = 'admin' and p.id <> me
      and not exists (select 1 from notifications n where n.user_id = p.id and n.kind = 'security' and n.title = '🔐 Naye device se login: ' || coalesce(nm, '?') and n.created_at > now() - interval '24 hours');
  end if;
  if random() < 0.02 then delete from login_log where first_at < now() - interval '400 days'; end if;
  return jsonb_build_object('ok', true, 'new', fresh, 'session', sid);
end $$;

-- ---- every 10 minutes
create or replace function public.sec_tick() returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare r record; half int := 0; old_ int := 0; g int;
begin
  if auth.uid() is not null then raise exception 'Permission denied'; end if;
  -- the right password, but the code never came: its owner should know, and that login ends
  for r in select s.user_id, p.full_name, count(*) n, (array_agg(coalesce(host(s.ip), '') order by s.created_at desc))[1] ip, array_agg(s.id) ids
           from auth.sessions s join profiles p on p.id = s.user_id
           where s.created_at < now() - interval '10 minutes'
             and exists (select 1 from auth.mfa_factors f where f.user_id = s.user_id and f.status = 'verified')
             and not exists (select 1 from ops_mfa_pass q where q.session_id = s.id)
           group by 1, 2 loop
    half := half + r.n;
    delete from auth.sessions where id = any(r.ids);
    select count(*) into g from auth.mfa_challenges m join auth.mfa_factors f on f.id = m.factor_id where f.user_id = r.user_id and m.verified_at is null and m.created_at > now() - interval '1 hour';
    insert into notifications(user_id, kind, title, body, link)
    select p.id, 'security', case when p.id = r.user_id then '⚠️ Aapke password se login hua, par code nahi diya' else '⚠️ Password sahi, code nahi: ' || r.full_name end,
      concat_ws(' · ', 'IP ' || nullif(r.ip, ''), case when g > 2 then g || ' galat code' end) || case when p.id = r.user_id then ' — aap the to theek hai. Aap nahi the to turant password badlo.' else ' — unse pucho, warna unka password badlo.' end,
      case when p.id = r.user_id then '#/dashboard' else '#/team' end
    from profiles p where p.active and (p.id = r.user_id or (p.role = 'admin' and g > 2))
      and not exists (select 1 from notifications n where n.user_id = p.id and n.kind = 'security' and n.title like '⚠️ %' and n.created_at > now() - interval '6 hours');
  end loop;
  -- a browser that was closed without logging out keeps its login open; nobody used it for 3 days → closed
  -- (the Developer Panel has "keep me signed in": 30 days there)
  delete from auth.sessions s where greatest(s.created_at, coalesce(s.refreshed_at at time zone 'utc', s.created_at))
    < now() - case when exists (select 1 from login_log l where l.session_id = s.id and l.browser like 'Developer Panel%') then interval '30 days' else interval '3 days' end;
  get diagnostics old_ = row_count;
  delete from ops_mfa_pass p where p.at < now() - interval '1 hour' and not exists (select 1 from auth.sessions s where s.id = p.session_id);
  delete from ops_mfa_trust where expires_at < now();
  return jsonb_build_object('half', half, 'closed', old_);
end $$;
revoke all on function public.sec_tick() from public, anon, authenticated;
select cron.schedule('crm-security', '4-59/10 * * * *', 'select public.sec_tick()');

-- a small one from the safety check: a fixed search path here too
alter function public.name_key(text) set search_path to 'public', 'extensions';
