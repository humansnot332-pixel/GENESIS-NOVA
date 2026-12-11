-- 162 · Vendor categories (v231): what each vendor supplies — Laptops, Printer, Networking, UPS…
-- One vendor can supply many things, often through a different person for each (Redington: licences,
-- Google Workspace, distribution), so every line keeps its own contact + phone.
-- The rows themselves come from the owner's vendor sheet and are loaded straight into the database,
-- never into this public repo.

create table if not exists public.vendor_supply (
  id bigint generated always as identity primary key,
  vendor_id bigint not null references public.vendors(id) on delete cascade,
  category text not null check (length(btrim(category)) between 1 and 60),
  products text check (products is null or length(products) <= 200),
  contact text check (contact is null or length(contact) <= 120),
  phone text check (phone is null or length(phone) <= 60),
  import_batch bigint,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists vendor_supply_vendor on public.vendor_supply (vendor_id);
create index if not exists vendor_supply_cat on public.vendor_supply (lower(category));
create unique index if not exists vendor_supply_uniq
  on public.vendor_supply (vendor_id, lower(category), coalesce(lower(contact), ''), coalesce(phone, ''));

alter table public.vendor_supply enable row level security;
drop policy if exists vs_select on public.vendor_supply;
drop policy if exists vs_insert on public.vendor_supply;
drop policy if exists vs_update on public.vendor_supply;
drop policy if exists vs_delete on public.vendor_supply;
create policy vs_select on public.vendor_supply for select to authenticated using ((select public.is_active()));
create policy vs_insert on public.vendor_supply for insert to authenticated with check ((select public.is_active()));
create policy vs_update on public.vendor_supply for update to authenticated using ((select public.is_active())) with check ((select public.is_active()));
create policy vs_delete on public.vendor_supply for delete to authenticated using ((select public.is_active()));
revoke all on public.vendor_supply from public, anon;
grant select, insert, update, delete on public.vendor_supply to authenticated;
