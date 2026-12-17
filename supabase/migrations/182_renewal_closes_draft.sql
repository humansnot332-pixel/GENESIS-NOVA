-- 182 (17 Dec 2026): a renewal that is closed takes its unsent CRM draft with it.
--  · Renewed / Lost / Cancelled (✔ Renewed button, the renewal form, or OBF approval) → the renewal's quotation that is still
--    a draft and never went to the customer is deleted, so it leaves Quotations → ⚡ Renewal drafts by itself.
--  · Never touched: a quotation that was sent (sent_at set / not draft), or one with an OBF, proforma, order, mail or revision on it.
--  · One-time clean-up of drafts already left behind by closed renewals.
create or replace function public.renewal_drop_drafts(p_ren bigint) returns int
language plpgsql security definer set search_path = public as $$
declare q record; n int := 0;
begin
  for q in select x.id from quotations x
            where x.renewal_id = p_ren and x.status::text = 'draft' and x.sent_at is null
              and not exists (select 1 from obfs o where o.quotation_id = x.id)
              and not exists (select 1 from proformas p where p.quotation_id = x.id)
              and not exists (select 1 from orders o where o.quotation_id = x.id)
              and not exists (select 1 from email_messages e where e.quote_id = x.id)
              and not exists (select 1 from quotations r where r.revision_of = x.id) loop
    update renewals set quote_id = null where quote_id = q.id;
    delete from quotations where id = q.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.renewal_drop_drafts(bigint) from public, anon, authenticated;

create or replace function public.renewal_close_drafts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status::text not in ('active', 'unconfirmed') and old.status::text in ('active', 'unconfirmed') then
    perform public.renewal_drop_drafts(new.id);
  end if;
  return new;
end $$;
revoke all on function public.renewal_close_drafts() from public, anon, authenticated;

drop trigger if exists renewals_close_drafts on public.renewals;
create trigger renewals_close_drafts after update of status on public.renewals
  for each row execute function public.renewal_close_drafts();

-- drafts already left behind by renewals that were closed before this
do $$ declare r record; begin
  for r in select distinct x.renewal_id id from quotations x join renewals rn on rn.id = x.renewal_id
            where x.status::text = 'draft' and x.sent_at is null and rn.status::text not in ('active', 'unconfirmed') loop
    perform public.renewal_drop_drafts(r.id);
  end loop;
end $$;
