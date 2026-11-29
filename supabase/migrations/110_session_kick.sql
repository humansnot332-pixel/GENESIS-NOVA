-- =====================================================================
--  110 · "Bahar karo" works at once
--   Signing a device out removed its refresh token, but its access token stayed valid for up to
--   an hour, so the phone kept working. Now a session ended from the CRM is refused by the
--   database straight away (every "who am I" helper checks it), and the app on that device
--   asks every minute / when it comes back to the front and logs itself out.
--   + a session that was already open before 109 gets its device / browser filled in.
-- =====================================================================
create or replace function public.session_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from public.login_log l
     where l.ended_at is not null
       and l.session_id = (select case when s ~ '^[0-9a-fA-F-]{36}$' then s::uuid end
                             from (select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb->>'session_id' s) x))
$$;
revoke all on function public.session_ok() from public, anon;
grant execute on function public.session_ok() to authenticated;

create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active from public.profiles where id = auth.uid()), false) and public.session_ok()
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid() and active), false) and public.session_ok()
$$;
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin', 'manager') from public.profiles where id = auth.uid() and active), false) and public.session_ok()
$$;
create or replace function public.my_role() returns user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and active and public.session_ok()
$$;
create or replace function public.my_people() returns uuid[]
language sql stable security definer set search_path = public as $$
  select case when not public.session_ok() then '{}'::uuid[]
              when public.team_mgr()
              then coalesce((select array_agg(p.id) from public.profiles p where p.team_id = public.my_team()), '{}') || auth.uid()
              else array[auth.uid()] end
$$;

-- the app asks: is this login still allowed?
create or replace function public.session_alive() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.session_ok()
$$;
revoke all on function public.session_alive() from public, anon;
grant execute on function public.session_alive() to authenticated;

-- log_login: an ended session is not brought back; an old row without device details gets them
do $do$
declare d text := pg_get_functiondef('public.log_login(jsonb)'::regprocedure);
        a text := 'on conflict (session_id) do update set last_at = now()';
        b text := 'on conflict (session_id) do update set last_at = now(),'
               || ' device = coalesce(login_log.device, excluded.device), os = coalesce(login_log.os, excluded.os),'
               || ' browser = coalesce(login_log.browser, excluded.browser), model = coalesce(login_log.model, excluded.model),'
               || ' app = login_log.app or excluded.app, device_key = coalesce(login_log.device_key, excluded.device_key)'
               || ' where login_log.ended_at is null';
begin
  if position('coalesce(login_log.device, excluded.device)' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'log_login: anchor not found'; end if;
  d := replace(d, a, b);
  -- with the WHERE the upsert can return no row → fresh stays null → treat as "not new"
  d := replace(d, 'if fresh and k is not null', 'if coalesce(fresh, false) and k is not null');
  execute d;
end $do$;
