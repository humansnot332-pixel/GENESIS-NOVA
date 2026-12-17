-- Quotations list sorts by the date it shows (quote_date), then the time it was made.
-- An edited quote date (e.g. a draft re-dated before sending) now moves the quotation to its place in the list.
create index if not exists quotations_qdate_list_idx on public.quotations (quote_date desc, created_at desc, id desc);
