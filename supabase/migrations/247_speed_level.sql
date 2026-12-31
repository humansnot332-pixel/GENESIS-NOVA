-- 247 · Speed: when is it "slow"? One answer of 5 seconds or more counts (somebody sat and waited), like a page of 4 seconds;
--        a high average of only a few answers does not, unless at least two of them were slow.
create or replace function public.dev_speed_level(s ops_speed) returns smallint language sql immutable set search_path = public as $$
  select (case when (enough and s.ms >= s.n * 1000::bigint) or (s.slow >= 3 and s.slow >= s.n * 0.2) or s.pmx >= 10000 or (s.n = 0 and s.pn = 0 and s.site >= 5000) then 2
               when (enough and s.ms >= s.n * 400::bigint) or (s.slow >= 2 and s.slow >= s.n * 0.05) or s.mx >= 5000 or s.pmx >= 4000 or (s.n = 0 and s.pn = 0 and s.site >= 2000) then 1 else 0 end)::smallint
    from (select s.n >= 20 or (s.n >= 5 and s.slow >= 2) enough) x
$$;
update public.ops_speed s set lvl = public.dev_speed_level(s), why = case when public.dev_speed_level(s) = 0 then null when src = 'srv' then 'The server itself answered slowly.' else why end
 where s.lvl <> public.dev_speed_level(s);
