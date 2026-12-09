-- 158 (v221, 9 Dec 2026): live updates for approvals that used to need a manual refresh
-- (owner: "attendance mein raised ticket approve hota hai tho fatak se update nahi hota").
-- Realtime sends a change only to people whose row rules (RLS) let them read that row.
-- Not added: attendance (last_seen changes on every ping — too chatty), emp_hr (bank / personal details).
do $$
declare t text;
begin
  foreach t in array array['att_requests', 'att_late_asks', 'leave_requests', 'obfs', 'proformas', 'purchase_orders',
                           'emp_docs', 'emp_letters', 'emp_resign'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
