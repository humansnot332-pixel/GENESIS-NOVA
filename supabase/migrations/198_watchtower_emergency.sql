-- 198 · Watchtower emergency mode.
-- 1) ops_note / ops_clear were callable by anyone with the public key (anon) and by every
--    signed-in user: they could raise fake admin alerts or close real problems. Only the
--    server's own functions (security definer, owned by postgres) and service_role call them now.
-- 2) When the app cannot start in someone's browser (a bad deploy, a missing file), frame-guard.js
--    reports it with p_route = 'boot'. That now opens a critical Watchtower problem at once,
--    so "CRM band hai" shows up on Watchtower with its own fix prompt.

revoke execute on function public.ops_note(text, text, text, text, text, text, text, integer, integer, boolean) from public, anon, authenticated;
revoke execute on function public.ops_clear(text) from public, anon, authenticated;
grant execute on function public.ops_note(text, text, text, text, text, text, text, integer, integer, boolean) to service_role;
grant execute on function public.ops_clear(text) to service_role;

create or replace function public.log_client_error(p_msg text, p_stack text default null, p_route text default null, p_ua text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_who text; v_users int;
begin
  if auth.uid() is null or coalesce(btrim(p_msg), '') = '' then return; end if;
  if (select count(*) from client_errors where user_id = auth.uid() and last_at > now() - interval '1 hour') >= 40 then return; end if;
  v_who := (select full_name from profiles where id = auth.uid());
  select id into v_id from client_errors where user_id = auth.uid() and msg = left(p_msg, 500) and last_at > now() - interval '10 minutes' limit 1;
  if v_id is not null then
    update client_errors set n = n + 1, last_at = now(), route = coalesce(left(p_route, 60), route) where id = v_id;
  else
    insert into client_errors(user_id, who, route, msg, stack, ua)
    values (auth.uid(), v_who, left(p_route, 60), left(p_msg, 500), left(p_stack, 2000), left(p_ua, 200));
  end if;
  -- the app did not start at all: that is "CRM band hai", not an ordinary screen error
  if p_route = 'boot' then
    select count(distinct user_id) into v_users from client_errors where route = 'boot' and last_at > now() - interval '30 minutes';
    perform ops_note('boot', 'frontend', 'crit', 'CRM is not opening — the app fails to start',
      left(p_msg, 500) || E'\nUser: ' || coalesce(v_who, '?') || coalesce(E'\n' || left(p_stack, 1200), '') || coalesce(E'\nBrowser: ' || left(p_ua, 200), ''),
      'boot · app start',
      'Most likely the last deploy broke a file. Check the newest commits on main, open the site in headless Chromium and read the console, then fix or revert the bad commit, bump the CACHE in sw.js and push to main.',
      v_users, 1, false);
  end if;
  if random() < 0.02 then delete from client_errors where last_at < now() - interval '30 days'; end if;
end $$;
revoke all on function public.log_client_error(text, text, text, text) from public, anon;
grant execute on function public.log_client_error(text, text, text, text) to authenticated;
