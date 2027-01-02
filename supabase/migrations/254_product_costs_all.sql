-- 254 · Products & prices: a saved cost was not shown.
-- product_costs() gave one row for EVERY product, and the server sends at most 1,000 rows per request: with 1,237 products
-- the newest ones had no cost on the screen (the form showed it empty, and saving again wrote that empty cost over it).
-- Now: only the products that have a cost or a vendor price, in a fixed order so the app can read it page by page.
create or replace function public.product_costs()
returns table(id bigint, cost_price numeric, best_vendor text, best_price numeric, best_at timestamp with time zone)
language sql stable security definer set search_path to 'public' as $$
  select p.id, pc.cost_price, v.vendor, v.price, v.updated_at
  from products p
  left join product_cost pc on pc.product_id = p.id
  left join lateral (select vendor, price, updated_at from vendor_prices vp
                     where vp.product_id = p.id and (vp.valid_till is null or vp.valid_till >= current_date)
                     order by price, updated_at desc limit 1) v on true
  where (select public.is_manager()) and (pc.cost_price is not null or v.price is not null)
  order by p.id
$$;
revoke all on function public.product_costs() from public, anon;
grant execute on function public.product_costs() to authenticated;
