-- 176 · Autodesk card: "last sync" counts only subscription exports
-- (adsk_runs now also holds usage-export trials, kind = 'usage').
create or replace function public.adsk_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_env text := coalesce((select value ->> 'env' from settings where key = 'autodesk'), 'stg');
begin
  if not (select public.is_manager()) then return null; end if;
  return jsonb_build_object(
    'env', v_env,
    'runs', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id desc), '[]') from
              (select id, csn, status, started_at, finished_at, rows, left(error, 300) error, who from adsk_runs
                where env = v_env and kind = 'subscriptions' order by id desc limit 6) r),
    'subs', (select count(*) from adsk_subs where env = v_env),
    'active', (select count(*) from adsk_subs where env = v_env and status ~* '^active'),
    'last_seen', (select max(seen_at) from adsk_subs where env = v_env));
end $$;
revoke all on function public.adsk_status() from public, anon;
grant execute on function public.adsk_status() to authenticated;
