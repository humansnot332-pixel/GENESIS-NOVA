-- 195 · Quotations page speed
--   The list's "18,003 quotations" total (an exact count) read the whole 21 MB table every time — 2–7 s when the
--   table wasn't in memory. This narrow index holds every column the count needs (the list's sort, the status /
--   date filters and the columns the read policy checks), so the count reads the index alone (≈1.5 MB).
--   Also serves the list itself (newest first, renewal drafts left out).
create index if not exists quotations_list_cnt_idx on public.quotations (quote_date desc, created_at desc, id desc)
  include (owner_id, import_batch, erp_by, lead_id, status) where not ren_draft;
analyze public.quotations;   -- (a vacuum, run separately, marks the pages all-visible so the count skips the table)
