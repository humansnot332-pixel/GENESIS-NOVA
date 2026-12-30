-- 240 · Day summary opens fast (it failed on 30 Dec: "canceling statement due to statement timeout" after 10 s)
--   Three of its questions had no index and read a whole table every time. The function itself is unchanged.
set local lock_timeout = '8s';
-- "quotations opened by the customer today": read all 18,000+ quotations to find the few that were ever opened
create index if not exists quotations_viewed_idx on public.quotations (last_viewed_at) where last_viewed_at is not null;
-- "quotations that expire in the next 3 days"
create index if not exists quotations_expiry_idx on public.quotations ((quote_date + coalesce(validity_days, 30))) where status = 'sent';
-- "won today" (also used by the Daily report)
create index if not exists act_won_idx on public.activities (created_at) where outcome = 'won' or body = 'Status → Won';
analyze public.quotations;
analyze public.activities;
