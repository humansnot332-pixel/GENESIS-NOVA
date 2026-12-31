-- 248 · The website's own answer time. pg_net works through its line of requests one batch after the other, so the time until an answer is
--        written down is mostly the time of the requests before it (3 to 6 s every full minute, while the website itself needs 0.3 s).
--        A quick answer is true in any case; a slow one only when nothing else was on the way. Otherwise: not known, the last true one stays.
create or replace function public.ops_net_ms(p_id bigint, p_sent timestamptz) returns int language sql stable security definer set search_path = public as $$
  select case when x.ms < 1500 or not exists (select 1 from net._http_response o where o.id <> p_id and o.created between p_sent - interval '8 seconds' and x.created) then greatest(1, x.ms) end
    from (select r.created, round(extract(epoch from r.created - p_sent) * 1000)::int ms from net._http_response r where r.id = p_id) x
$$;
-- the other apps are asked 20 seconds past the minute, when the line is empty
do $do$
declare f text := pg_get_functiondef('public.dev_tick()'::regprocedure);
begin
  if position('timeout_milliseconds := 15000), probe_at = clock_timestamp()' in f) = 0 then
    if position('timeout_milliseconds := 15000), probe_at = now()' in f) = 0 then raise exception 'another version of dev_tick'; end if;
    execute replace(f, 'timeout_milliseconds := 15000), probe_at = now()', 'timeout_milliseconds := 15000), probe_at = clock_timestamp()');
  end if;
end $do$;
select cron.schedule('dev-pulse', '3-58/5 * * * *', 'select pg_sleep(20); select public.dev_tick()');
-- what was written down so far is that waiting line, not the website
update public.ops_state set site_ms = null where site_ms >= 1500;
update public.ops_apps set site_ms = null where site_ms >= 1500;
update public.ops_speed set site = null where site >= 1500;
