-- 206: ERP items import (admin only).
-- The ERP quotations were first imported from a report that had no product lines, so each one got a single
-- placeholder line ("ERP report mein product ka naam nahi tha …"). The real lines (product, description, HSN,
-- qty, unit, price, tax) were later read from the ERP's own View pages into a CSV. The admin uploads that CSV
-- on the Products page; the browser groups it and calls these functions in batches.
--
-- erp_items_apply  : replaces ONLY that placeholder line; any quotation someone has edited is left alone.
--                    Totals are recomputed from the real lines (the ERP "quote value" often already had tax in it).
-- erp_product_fill : fills an empty description (notes) / HSN on products with the same name. Never overwrites.
-- No customer data lives in this file.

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
  perform set_config('crm.sys', 'on', true);        -- sent quotations are locked for people, not for this one-time fix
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
                       from jsonb_array_elements(s.items) i), 0) as tax
      from src s
  ), upd as (
    update public.quotations q
       set items = c.items, subtotal = c.sub, tax_total = c.tax, grand_total = c.sub + c.tax,
           round_off = false, round_amt = 0
      from calc c
     where q.quote_no = c.no
       and q.import_batch is not null
       and jsonb_typeof(q.items) = 'array' and jsonb_array_length(q.items) = 1
       and q.items->0->>'details' like 'ERP report mein product ka naam nahi tha%'
    returning q.id
  )
  select count(*) into n from upd;
  perform set_config('crm.sys', '', true);
  return jsonb_build_object('updated', n);
end $$;

create or replace function public.erp_product_fill(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare n int := 0;
begin
  if not public.is_admin() then raise exception 'ERPIMP: sirf admin ye import chala sakta hai'; end if;
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) > 2000 then
    raise exception 'ERPIMP: ek baar mein 2000 tak products bhejo';
  end if;
  with src as (
    select distinct on (lower(btrim(x->>'name'))) lower(btrim(x->>'name')) as k,
           nullif(left(btrim(coalesce(x->>'notes', '')), 1000), '') as notes,
           nullif(left(btrim(coalesce(x->>'hsn', '')), 20), '') as hsn
      from jsonb_array_elements(p) x
     where coalesce(btrim(x->>'name'), '') <> ''
  ), upd as (
    update public.products pr
       set notes = case when coalesce(btrim(pr.notes), '') = '' then coalesce(s.notes, pr.notes) else pr.notes end,
           hsn   = case when coalesce(btrim(pr.hsn), '') = '' then coalesce(s.hsn, pr.hsn) else pr.hsn end
      from src s
     where lower(btrim(pr.name)) = s.k
       and ((coalesce(btrim(pr.notes), '') = '' and s.notes is not null) or (coalesce(btrim(pr.hsn), '') = '' and s.hsn is not null))
    returning pr.id
  )
  select count(*) into n from upd;
  return jsonb_build_object('updated', n);
end $$;

revoke all on function public.erp_items_apply(jsonb) from public, anon;
revoke all on function public.erp_product_fill(jsonb) from public, anon;
grant execute on function public.erp_items_apply(jsonb) to authenticated;
grant execute on function public.erp_product_fill(jsonb) to authenticated;
