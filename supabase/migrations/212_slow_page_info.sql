-- 212 · Slow page reports say where the time went (Watchtower #8, #10)
--   A report was only "page, 5.1 s". The database had answered in 0.07 s, and nothing told whether the rest was the network
--   or the browser. The app now adds a short note: how many requests, when the last one ended, the slowest one, the connection.
--   Only request paths and timings — no ids, no customer data. An app version without the note keeps working.
alter table public.ops_slow add column if not exists info text;
drop function if exists public.log_slow_page(text, int);
create or replace function public.log_slow_page(p_route text, p_ms int, p_info text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_ms is null or p_ms < 1000 or p_ms > 600000 then return; end if;
  if (select count(*) from ops_slow where user_id = auth.uid() and at > now() - interval '1 hour') >= 30 then return; end if;
  insert into ops_slow(user_id, route, ms, info) values (auth.uid(), left(p_route, 40), p_ms, left(p_info, 300));
end $$;
revoke all on function public.log_slow_page(text, int, text) from public, anon;
grant execute on function public.log_slow_page(text, int, text) to authenticated;
