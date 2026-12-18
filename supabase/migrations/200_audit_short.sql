-- 200 · Audit page loads fast: the list gets a one-line summary of each change instead of the full row JSON.
-- Before: every page fetched audit_log.* — 100 rows ≈ 370 KB (a quotation insert/delete carries the whole row).
-- Now: the page asks for audit_short (computed field, ≈ 20 KB a page); the full JSON is fetched only when a row is opened.
-- Same text as the page's old short(): the first 4 keys, "key: old → new" for an update pair.
create or replace function public.audit_short(a public.audit_log) returns text
language sql stable set search_path = public as $$
  select left(coalesce(string_agg(
           case when jsonb_typeof(e.value) = 'array' and jsonb_array_length(e.value) = 2
                then e.key || ': ' || left((e.value->0)::text, 60) || ' → ' || left((e.value->1)::text, 60)
                else e.key end, '; ' order by e.n), ''), 400)
    from (select key, value, row_number() over () n from jsonb_each(case when jsonb_typeof(a.changes) = 'object' then a.changes else '{}'::jsonb end)) e
   where e.n <= 4
$$;
revoke all on function public.audit_short(public.audit_log) from public, anon;
grant execute on function public.audit_short(public.audit_log) to authenticated;
