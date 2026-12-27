-- 220 · Tasks opens with less work for the server (Watchtower #12)
--   "Quotations sent in the last 60 days" read all 18,000+ quotations on every open; now it goes straight to those rows.
create index if not exists quotations_status_sent_idx on public.quotations (status, sent_at desc);
