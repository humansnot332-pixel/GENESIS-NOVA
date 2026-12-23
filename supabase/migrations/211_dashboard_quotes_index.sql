-- 211 · Dashboard slow to open (Watchtower #3, again)
--   dashboard_range adds up quotations (count, value, won). With a wide date range (This year / All time) it read the whole
--   quotations table — 36 MB, because the rows carry items and T&C — just for a status and a total. The first read after a
--   quiet spell took 2-4 s, the next ones 0.1 s. This small index holds every column those sums and the q_select rule need,
--   so the table itself is not read any more.
create index if not exists quotations_dash_idx on public.quotations (quote_date)
  include (status, grand_total, owner_id, import_batch, erp_by, lead_id);
