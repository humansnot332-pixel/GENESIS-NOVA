-- Watchtower #14 · "canceling statement due to statement timeout" on Quotations, while searching "kumar".
-- Under row-level security PostgreSQL may not use the trigram index for ILIKE (the operator is not "leakproof"),
-- so every search read all ~18,000 quotations (42 MB). With the memory cold and the background jobs of the full /
-- half hour running, that crossed the 8 s limit.
-- Now: priv.quote_find() uses the index and returns only ids; public.quote_hits() keeps the ones the user may see
-- (their own row-level security decides). The page then asks for those rows only.
create schema if not exists priv;
revoke all on schema priv from public;
grant usage on schema priv to authenticated;      -- not one of the API's schemas: nothing in it can be called from outside

-- words → ids of all matching quotations · null = nothing to gain (only short words) or more than p_cap matches
create or replace function priv.quote_find(p_q text, p_items text, p_cap int)
returns bigint[] language plpgsql volatile security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare c text; ids bigint[]; est json;      -- volatile only because EXPLAIN is not allowed otherwise; it changes nothing
begin
  if coalesce(p_q, '') || ' ' || coalesce(p_items, '') !~ '[[:alnum:]]{3}' then return null; end if;
  select string_agg(format('%I ilike %L', x.col, '%' || replace(replace(replace(x.w, '\', '\\'), '%', '\%'), '_', '\_') || '%'), ' and ')
    into c
    from (select 'search_text' col, w from unnest(string_to_array(left(p_q, 400), ' ')) w
          union all select 'items_text', w from unnest(string_to_array(left(p_items, 400), ' ')) w) x
   where x.w <> '';
  -- a very common word ("autocad" = every third quotation): the list finds its first 100 faster by date → don't read here
  execute 'explain (format json) select 1 from public.quotations where ' || c into est;
  if (est->0->'Plan'->>'Plan Rows')::numeric > p_cap then return null; end if;
  execute format('select coalesce(array_agg(id), ''{}'') from (select id from public.quotations where %s limit %s) t', c, p_cap + 1) into ids;
  return case when cardinality(ids) > p_cap then null else ids end;
end $$;
revoke all on function priv.quote_find(text, text, int) from public;
grant execute on function priv.quote_find(text, text, int) to authenticated;

create or replace function public.quote_hits(p_q text default '', p_items text default '')
returns bigint[] language plpgsql stable security invoker set search_path to 'public', 'pg_temp' as $$
declare ids bigint[] := priv.quote_find(p_q, p_items, 1500);
begin
  if ids is null or cardinality(ids) = 0 then return ids; end if;
  select coalesce(array_agg(id), '{}') into ids from quotations where id = any(ids);
  return case when cardinality(ids) > 1200 then null else ids end;    -- the ids travel in the address of the next request
end $$;
revoke all on function public.quote_hits(text, text) from public, anon;
grant execute on function public.quote_hits(text, text) to authenticated;

-- the heavy lead jobs no longer start in the same second as everything else (:00, :05, :15, :30 …)
do $$ begin
  if to_regclass('cron.job') is not null then
    perform cron.alter_job(jobid, schedule := '1-59/3 * * * *') from cron.job where jobname = 'crm-verify-leads' and schedule = '*/3 * * * *';
    perform cron.alter_job(jobid, schedule := '2-59/5 * * * *') from cron.job where jobname = 'crm-osm' and schedule = '*/5 * * * *';
    perform cron.alter_job(jobid, schedule := '9,29,50 3-13 * * 1-6') from cron.job where jobname = 'crm-overture' and schedule = '*/20 3-13 * * 1-6';
  end if;
end $$;
