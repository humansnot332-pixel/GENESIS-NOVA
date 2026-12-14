-- 170 · speed
--  • quotation search ("sharma", "PR/26/19") used to read all ~18,000 rows: trigram indexes on the number and the
--    customer name make it an index lookup (the list asks quote_no.ilike / to_party->>name.ilike)
--  • adsk_usage insert rule: auth.uid() once per statement, not once per row (Supabase advisor)
create index if not exists quotations_no_trgm on public.quotations using gin (quote_no gin_trgm_ops);
create index if not exists quotations_toname_trgm on public.quotations using gin ((to_party ->> 'name') gin_trgm_ops);

drop policy if exists au_insert on public.adsk_usage;
create policy au_insert on public.adsk_usage for insert to authenticated
  with check ((select public.is_manager()) and created_by = (select auth.uid()));

analyze public.quotations;
