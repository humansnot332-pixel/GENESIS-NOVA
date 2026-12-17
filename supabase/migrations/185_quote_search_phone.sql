-- the quotation search text also carries the phone as bare digits, so "98201 23456" / "+91-98201…" find it
drop index if exists public.quotations_search_trgm;
alter table public.quotations drop column if exists search_text;
alter table public.quotations add column search_text text generated always as (
  coalesce(quote_no, '') || ' ' || coalesce(to_party->>'name', '') || ' ' || coalesce(to_party->>'contact', '') || ' ' ||
  coalesce(to_party->>'email', '') || ' ' || coalesce(to_party->>'phone', '') || ' ' ||
  regexp_replace(coalesce(to_party->>'phone', ''), '\D', '', 'g') || ' ' || coalesce(to_party->>'gstin', '') || ' ' ||
  coalesce(ref, '') || ' ' || coalesce(items_text, '')) stored;
create index if not exists quotations_search_trgm on public.quotations using gin (search_text gin_trgm_ops);
