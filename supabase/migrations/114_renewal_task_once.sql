-- =====================================================================
--  114 · One open "🔁 Renewal: … — company" call task per renewal.
--   The daily job makes the call task at 30 days, 7 days and on the day. If the earlier task was
--   still open it made a SECOND one (same title) → the Tasks page showed the same renewal twice,
--   both "Overdue". Now the open task is moved to today (and to the right person) instead.
--   + the duplicates already there are removed once (the newest stays).
-- =====================================================================
CREATE OR REPLACE FUNCTION public.renewal_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; stage int; who uuid; n int := 0; days int; ttl text; due timestamptz;
begin
  for r in select x.*, l.company, l.owner_id lead_owner from renewals x join leads l on l.id = x.lead_id
           where x.status = 'active' and x.end_date <= current_date + 30 loop
    days := r.end_date - current_date;
    stage := case when days < 0 then -1 when days = 0 then 0 when days <= 7 then 7 when days <= 15 then 15 else 30 end;
    if stage >= r.reminder_stage then continue; end if;
    who := coalesce(r.owner_id, r.lead_owner);
    if who is null then select id into who from profiles where active and role in ('admin','manager') order by role limit 1; end if;
    perform notify(who, 'renewal', case when days < 0 then '🔁 Renewal overdue: ' when days = 0 then '🔁 Renewal aaj: ' else '🔁 Renewal ' || days || ' din mein: ' end || r.company,
      r.product || coalesce(' · ₹' || to_char(r.amount, 'FM99,99,99,999'), '') || ' · ' || to_char(r.end_date, 'DD Mon YYYY'), '#/renewals', r.id);
    if stage in (30, 7, 0) then
      ttl := left('🔁 Renewal: ' || r.product || ' — ' || r.company, 200);   -- a long product / company name never stops the daily job
      due := (current_date::timestamp + interval '11 hours') at time zone 'Asia/Kolkata';
      update tasks set due_at = due, assignee_id = who where lead_id = r.lead_id and not done and title = ttl;
      if not found then
        insert into tasks(lead_id, assignee_id, title, due_at, created_by) values (r.lead_id, who, ttl, due, null);
      end if;
    end if;
    update renewals set reminder_stage = stage where id = r.id;
    n := n + 1;
  end loop;
  for r in select i.id, i.invoice_no, i.owner_id, i.due_date, i.to_party->>'name' party,
                  i.amount - coalesce((select sum(amount) from payments p where p.invoice_id = i.id), 0) bal
           from invoices i where not i.cancelled and i.due_date = current_date - 1 loop
    if r.bal > 0.5 then
      perform notify(r.owner_id, 'payment', '💰 Payment overdue: ' || coalesce(r.party, r.invoice_no),
        r.invoice_no || ' · ₹' || to_char(r.bal, 'FM99,99,99,999') || ' due', '#/orders', r.id);
    end if;
  end loop;
  return n;
end $function$;
revoke all on function public.renewal_reminders() from public, anon, authenticated;

-- once: the same renewal task open twice → keep the newest
delete from public.tasks t
 where not t.done and t.title like '🔁 Renewal:%'
   and exists (select 1 from public.tasks u where not u.done and u.lead_id = t.lead_id and u.title = t.title and u.id > t.id);
