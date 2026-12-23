-- 208: ERP items import, round 2 — lines that came in at ₹0.
-- The ERP's AMC (and some older) quotations show no Price / Taxable columns, only the line Total (before GST).
-- The 206/207 import read only Price / Taxable → those lines got price 0 (≈4,960 quotations). The importer now takes
-- Total ÷ Qty; this lets the import put the right lines on a quotation that still holds exactly the lines it brought
-- (same number of lines, same product names, in order, at least one at ₹0) — an edited quotation is left alone.
-- No customer data here.

-- the quotations the import may still change: the old placeholder line, or imported lines with a ₹0 price
create or replace function public.erp_items_targets()
returns setof text
language sql
stable
security definer
set search_path = public
as $$
  select q.quote_no from public.quotations q
   where public.is_admin() and q.import_batch is not null and jsonb_typeof(q.items) = 'array'
     and ((jsonb_array_length(q.items) = 1
           and (q.items->0->>'details' like 'ERP report mein product ka naam nahi tha%'
                or q.items->0->>'details' ~ '^(\d+ items · )?ERP report mein sirf total amount tha'))
          or exists (select 1 from jsonb_array_elements(q.items) i
                      where coalesce(nullif(i->>'price', ''), '0') ~ '^-?0*(\.0*)?$'));
$$;
revoke all on function public.erp_items_targets() from public, anon;
grant execute on function public.erp_items_targets() to authenticated;

create or replace function public.erp_items_apply(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare n int := 0;
begin
  if not public.is_admin() then raise exception 'ERPIMP: sirf admin ye import chala sakta hai'; end if;
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 500 then
    raise exception 'ERPIMP: ek baar mein 500 tak quotations bhejo';
  end if;
  perform set_config('crm.sys', 'on', true);
  with src as (
    select distinct on (x->>'no') x->>'no' as no, x->'items' as items
      from jsonb_array_elements(p) x
     where jsonb_typeof(x->'items') = 'array' and jsonb_array_length(x->'items') between 1 and 300
  ), calc as (
    select s.no, s.items, public.items_total(s.items) as sub,
           coalesce((select round(sum(
                      round(case when i->>'qty' ~ '^-?\d+(\.\d+)?$' then (i->>'qty')::numeric else 0 end
                          * case when i->>'price' ~ '^-?\d+(\.\d+)?$' then (i->>'price')::numeric else 0 end, 2)
                      * case when i->>'tax' ~ '^\d+(\.\d+)?$' then (i->>'tax')::numeric else 0 end / 100), 2)
                       from jsonb_array_elements(s.items) i), 0) as tax,
           (select array_agg(i->>'desc' order by o) from jsonb_array_elements(s.items) with ordinality t(i, o)) as descs
      from src s
  ), upd as (
    update public.quotations q
       set items = c.items, subtotal = c.sub, tax_total = c.tax, grand_total = c.sub + c.tax,
           round_off = false, round_amt = 0
      from calc c
     where q.quote_no = c.no
       and q.import_batch is not null
       and jsonb_typeof(q.items) = 'array'
       and (
         -- the old one-line placeholder
         (jsonb_array_length(q.items) = 1
          and (q.items->0->>'details' like 'ERP report mein product ka naam nahi tha%'
               or q.items->0->>'details' ~ '^(\d+ items · )?ERP report mein sirf total amount tha'))
         -- or exactly the lines the import brought, with a ₹0 line the file now prices
         or (jsonb_array_length(q.items) = jsonb_array_length(c.items)
             and (select array_agg(i->>'desc' order by o) from jsonb_array_elements(q.items) with ordinality t(i, o)) = c.descs
             and exists (select 1 from jsonb_array_elements(q.items) i where coalesce(nullif(i->>'price', ''), '0') ~ '^-?0*(\.0*)?$')
             and c.sub > coalesce(q.subtotal, 0))
       )
    returning q.id
  )
  select count(*) into n from upd;
  perform set_config('crm.sys', '', true);
  return jsonb_build_object('updated', n);
end $$;
