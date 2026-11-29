-- =====================================================================
--  109 · Login record — how many times, on which device
--   One row per login session (the JWT's session_id): first time it was seen (= the login),
--   last time the app was opened on it, device / OS / browser (from the app), user agent + IP
--   (from the request itself). Each person sees their own; Admin / Director / IT Head see all.
--   A login from a device this person never used before → a bell notification to them.
--   Sign a device out: yourself any of your own sessions, an Admin anyone's.
-- =====================================================================
create table if not exists public.login_log (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null unique,
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now(),
  device     text,           -- "Phone" / "Computer" / "Tablet"
  os         text,
  browser    text,
  model      text,
  app        boolean not null default false,   -- opened as the installed app
  device_key text,           -- a random id this browser keeps (same browser = same key)
  ip         text,
  ua         text,
  ended_at   timestamptz      -- signed out from the CRM ("Bahar karo")
);
create index if not exists login_log_user_idx on public.login_log(user_id, first_at desc);
alter table public.login_log enable row level security;
drop policy if exists login_select on public.login_log;
create policy login_select on public.login_log for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
grant select on public.login_log to authenticated;
revoke all on public.login_log from anon;

-- the app calls this when it opens: a new session = a new login row; the same session only moves last_at
create or replace function public.log_login(p_info jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  cl jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  hd jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  sid uuid; k text := left(nullif(btrim(p_info->>'key'), ''), 64); fresh boolean; seen boolean;
  lab text;
begin
  if me is null or not public.is_active() then return jsonb_build_object('ok', false); end if;
  begin sid := (cl->>'session_id')::uuid; exception when others then sid := null; end;
  if sid is null then return jsonb_build_object('ok', false, 'reason', 'no_session'); end if;
  seen := k is not null and exists (select 1 from login_log where user_id = me and device_key = k);
  insert into login_log(user_id, session_id, device, os, browser, model, app, device_key, ip, ua)
  values (me, sid, left(p_info->>'device', 20), left(p_info->>'os', 40), left(p_info->>'browser', 40), left(p_info->>'model', 60),
          coalesce((p_info->>'app')::boolean, false), k,
          left(btrim(split_part(coalesce(hd->>'cf-connecting-ip', hd->>'x-forwarded-for', hd->>'x-real-ip', ''), ',', 1)), 45), left(hd->>'user-agent', 300))
  on conflict (session_id) do update set last_at = now()
  returning (xmax = 0) into fresh;
  -- a new login from a device never seen before (and not the very first login) → tell the person
  if fresh and k is not null and not seen and exists (select 1 from login_log where user_id = me and session_id <> sid) then
    lab := concat_ws(' · ', nullif(p_info->>'device', ''), nullif(concat_ws(' on ', nullif(p_info->>'browser', ''), nullif(p_info->>'os', '')), ''));
    insert into notifications(user_id, kind, title, body, link)
    values (me, 'security', '🔐 Naye device se login', coalesce(nullif(lab, ''), 'Naya device') || ' — aap nahi the? Turant password badlo aur Mera profile → Logins se us device ko bahar karo.', '#/dashboard');
  end if;
  -- keep a year
  if random() < 0.02 then delete from login_log where first_at < now() - interval '400 days'; end if;
  return jsonb_build_object('ok', true, 'new', fresh, 'session', sid);
end $$;
revoke all on function public.log_login(jsonb) from public, anon;
grant execute on function public.log_login(jsonb) to authenticated;

-- my / someone's logins, with "still signed in?" from the auth sessions
create or replace function public.login_history(p_user uuid default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := coalesce(p_user, auth.uid()); res jsonb;
begin
  if u is distinct from auth.uid() and not public.is_admin() then raise exception 'Permission denied'; end if;
  select jsonb_build_object(
    'total', (select count(*) from login_log where user_id = u),
    'days30', (select count(*) from login_log where user_id = u and first_at > now() - interval '30 days'),
    'devices', (select count(distinct coalesce(device_key, session_id::text)) from login_log where user_id = u),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.first_at desc) from (
        select l.session_id, l.first_at, l.last_at, l.device, l.os, l.browser, l.model, l.app, l.ip, l.device_key, l.ua,
               (l.ended_at is null and exists (select 1 from auth.sessions s where s.id = l.session_id
                                                and (s.not_after is null or s.not_after > now()))) active
          from login_log l where l.user_id = u order by l.first_at desc limit greatest(1, least(coalesce(p_limit, 30), 200))) x), '[]'::jsonb))
    into res;
  return res;
end $$;
revoke all on function public.login_history(uuid, int) from public, anon;
grant execute on function public.login_history(uuid, int) to authenticated;

-- logins per person for the Team page (Admins)
create or replace function public.login_counts() returns table(user_id uuid, total bigint, days30 bigint, last_at timestamptz, last_device text)
language sql stable security definer set search_path = public as $$
  select l.user_id, count(*), count(*) filter (where l.first_at > now() - interval '30 days'), max(l.last_at),
         (array_agg(concat_ws(' · ', l.device, l.browser, l.os) order by l.last_at desc))[1]
    from login_log l where public.is_admin() group by l.user_id
$$;
revoke all on function public.login_counts() from public, anon;
grant execute on function public.login_counts() to authenticated;

-- sign a device out: own sessions, or anyone's for an Admin (the refresh token goes; the app on that
-- device is logged out within the hour at most, at once when it next talks to the server)
create or replace function public.end_session(p_session uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  select user_id into owner from login_log where session_id = p_session;
  if owner is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if owner <> auth.uid() and not public.is_admin() then raise exception 'Permission denied'; end if;
  delete from auth.sessions where id = p_session;
  update login_log set ended_at = now() where session_id = p_session;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.end_session(uuid) from public, anon;
grant execute on function public.end_session(uuid) to authenticated;

-- the sessions already signed in today count as the first logins
do $do$
begin
  if to_regclass('auth.sessions') is not null then
    insert into public.login_log(user_id, session_id, first_at, last_at, ip, ua)
    select s.user_id, s.id, s.created_at, coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at), host(s.ip), left(s.user_agent, 300)
      from auth.sessions s join public.profiles p on p.id = s.user_id
    on conflict (session_id) do nothing;
  end if;
end $do$;
