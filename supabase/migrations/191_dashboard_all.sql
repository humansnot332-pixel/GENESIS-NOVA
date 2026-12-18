-- =====================================================================
--  191 · Dashboard in one call (Watchtower #3: Dashboard slow to open)
--   The Dashboard asked 4 functions at once (+ their browser pre-checks): right after a login / reload the
--   database had to open many new connections together, and on this small server every call then took
--   1-4 s (normally 0.05-0.2 s). dashboard_all runs the same 4 functions one after another on ONE
--   connection and returns them together → same numbers, one request.
--   The "Aaj office" (attendance) part can't stop the rest of the Dashboard: on an error it is just null.
-- =====================================================================
create or replace function public.dashboard_all(p_from date default null, p_to date default null)
 returns jsonb language plpgsql stable set search_path to 'public' as $$
declare a jsonb;
begin
  begin a := public.att_today(); exception when others then a := null; end;
  return jsonb_build_object(
    'stats', public.dashboard_stats(),
    'range', public.dashboard_range(p_from, p_to),
    'calls', coalesce((select jsonb_agg(to_jsonb(c)) from public.calls_report_range(p_from, p_to) c), '[]'::jsonb),
    'att',   a);
end $$;
revoke all on function public.dashboard_all(date, date) from public, anon;
grant execute on function public.dashboard_all(date, date) to authenticated;
