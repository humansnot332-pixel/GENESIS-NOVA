-- 178 (16 Dec 2026): no back-dated PO / OBF dates.
-- A person typing a customer PO date (OBF "P.O. Date", Orders "PO date") or an OBF date can't pick a day before
-- today (IST). Only a changed date is checked, so old rows with old dates still save. System work (OBF approval
-- copying the PO date into the order, crm.sys = 'on') is not stopped. Vendor POs were already dated today by the
-- database (purchase_orders.po_date default, the field is read-only in the CRM).
create or replace function public.no_back_dates() returns trigger
language plpgsql set search_path = public as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if coalesce(current_setting('crm.sys', true), '') = 'on' then return new; end if;
  if new.po_date is not null and new.po_date < t and (tg_op = 'INSERT' or new.po_date is distinct from old.po_date) then
    raise exception 'PO date pichhli tareekh ki nahi ho sakti — aaj ya aage ki date daalo';
  end if;
  if tg_table_name = 'obfs' then
    if new.obf_date is not null and new.obf_date < t and (tg_op = 'INSERT' or new.obf_date is distinct from old.obf_date) then
      raise exception 'OBF date pichhli tareekh ki nahi ho sakti — aaj ya aage ki date daalo';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.no_back_dates() from public, anon, authenticated;

drop trigger if exists obfs_no_back_dates on public.obfs;
create trigger obfs_no_back_dates before insert or update of po_date, obf_date on public.obfs
  for each row execute function public.no_back_dates();
drop trigger if exists orders_no_back_dates on public.orders;
create trigger orders_no_back_dates before insert or update of po_date on public.orders
  for each row execute function public.no_back_dates();
