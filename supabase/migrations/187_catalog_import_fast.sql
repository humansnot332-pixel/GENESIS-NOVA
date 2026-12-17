-- ERP product import timed out (8 s limit): the stats refresh matched every product key against every
-- quoted line with IN (3 function calls each) → millions of calls. Now: each product's 3 keys are made
-- once and hash-joined; "already in the CRM" is one hash anti-join too.
create or replace function public.product_stats_refresh() returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  with it as (
    select public.prod_key(x->>'desc') k,
           case when (x->>'price') ~ '^-?[0-9]+(\.[0-9]+)?$' then (x->>'price')::numeric end pr,
           q.quote_date d, q.status
      from quotations q,
           jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) x
     where coalesce(x->>'opt', 'false') <> 'true'),
  agg as materialized (
    select k, count(*) n, count(*) filter (where status = 'won') w,
           (array_agg(pr order by d desc nulls last) filter (where pr > 0))[1] lp, max(d) ld
      from it where k <> '' group by k),
  pk as materialized (
    select distinct p.id, k.k
      from products p
      cross join lateral unnest(array[public.prod_key(p.name), public.prod_key(concat_ws(' ', p.brand, p.name)),
                                      public.prod_key(concat_ws(' ', p.brand, p.name, p.model))]) as k(k)),
  hit as (
    select distinct on (pk.id) pk.id, a.n, a.w, a.lp, a.ld
      from pk join agg a on a.k = pk.k
     order by pk.id, a.n desc)
  update products p set quoted_n = coalesce(h.n, 0), quoted_won = coalesce(h.w, 0), quoted_last = h.lp, quoted_last_at = h.ld
    from products p2 left join hit h on h.id = p2.id
   where p.id = p2.id
     and (p.quoted_n, p.quoted_won, p.quoted_last, p.quoted_last_at) is distinct from (coalesce(h.n, 0), coalesce(h.w, 0), h.lp, h.ld);
  get diagnostics n = row_count;
  return n;
end $function$;

create or replace function public.catalog_import(p_rows jsonb, p_file text, p_skipped jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare bid bigint; n int; dup int; total int;
begin
  if not public.is_manager() then raise exception 'Permission denied'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'Bad list'; end if;
  total := jsonb_array_length(p_rows);
  insert into import_batches(kind, file_name, counts, finished_at) values ('erp_products', left(coalesce(p_file, ''), 300), '{}', now()) returning id into bid;
  with src as (
    select distinct on (public.prod_key(r.name)) public.prod_key(r.name) k, r.*
      from jsonb_to_recordset(p_rows) as r(erp_id int, brand text, name text, model text, category text, unit text, hsn text,
                                           gst_rate numeric, active boolean, sku text, notes text, erp_category text)
     where btrim(coalesce(r.name, '')) <> ''
     order by public.prod_key(r.name), r.erp_id),
  ex as materialized (select public.prod_key(p.name) k from products p),
  exid as materialized (select p.erp_id from products p where p.erp_id is not null),
  ins as (
    insert into products(erp_id, brand, name, model, category, unit, hsn, gst_rate, active, sku, notes, erp_category, import_batch)
    select s.erp_id, nullif(left(btrim(s.brand), 80), ''), left(btrim(s.name), 300), nullif(left(btrim(s.model), 200), ''),
           nullif(left(btrim(s.category), 80), ''), coalesce(nullif(left(btrim(s.unit), 30), ''), 'Nos'), nullif(left(btrim(s.hsn), 12), ''),
           case when s.gst_rate in (0, 5, 12, 18, 28) then s.gst_rate else 18 end, coalesce(s.active, true),
           nullif(left(btrim(s.sku), 80), ''), nullif(left(btrim(s.notes), 1000), ''), nullif(left(btrim(s.erp_category), 120), ''), bid
      from src s
     where not exists (select 1 from ex where ex.k = s.k)
       and not exists (select 1 from exid where exid.erp_id = s.erp_id)
    returning 1)
  select count(*) into n from ins;
  dup := total - n;
  perform public.product_stats_refresh();
  update import_batches set counts = jsonb_build_object('products', n, 'already_there', dup) || coalesce(p_skipped, '{}'::jsonb) where id = bid;
  return jsonb_build_object('ok', true, 'batch', bid, 'products', n, 'already_there', dup,
    'quoted', (select count(*) from products where import_batch = bid and quoted_n > 0));
end $function$;
