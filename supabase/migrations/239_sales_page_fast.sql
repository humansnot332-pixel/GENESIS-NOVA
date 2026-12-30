-- 239 · Customer sales opens fast on "All time" (Watchtower #11)
--   The page read all 18,000+ quotations with every column (36 MB). The first read after a quiet while took 3–4 seconds.
--   1. Money, counts and months now come from a small index alone (about 2 MB). It replaces the Dashboard's index
--      (same columns plus three), so the number of indexes does not grow.
--   2. p_top = false leaves out "buys most", the only part that needs the full rows of the won quotations. The page shows
--      without it and fills that column a moment later. Left out or true = the same answer as before.
set local lock_timeout = '8s';
create index quotations_dash_idx2 on public.quotations (quote_date)
  include (status, grand_total, owner_id, import_batch, erp_by, lead_id, items_amt, items_n, created_at, id);
drop index public.quotations_dash_idx;
alter index public.quotations_dash_idx2 rename to quotations_dash_idx;
-- an index can answer alone only while the table is tidied often enough (default: after 20 % of the rows changed)
alter table public.quotations set (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.05);

drop function public.customer_sales(date, date, text, text, uuid, bigint, integer);
create function public.customer_sales(p_from date default null, p_to date default null, p_q text default null, p_cat text default null,
                                      p_owner uuid default null, p_lead bigint default null, p_limit integer default 300, p_top boolean default true)
 returns jsonb language plpgsql stable set search_path to 'public'
as $function$
declare res jsonb; qq text := nullif(btrim(lower(coalesce(p_q, ''))), ''); cat text := nullif(btrim(coalesce(p_cat, '')), ''); tops boolean := coalesce(p_top, true);
begin
  if qq is null and cat is null then
    -- f: only columns of quotations_dash_idx, so the big table is not read (quotations without a lead are few: their name is read)
    with f as (
      select q.id, q.lead_id, q.status, coalesce(q.quote_date, q.created_at::date) d, q.items_amt amt, q.lead_id::text k
        from quotations q
       where q.status in ('sent', 'won', 'lost') and q.items_n > 0 and q.lead_id is not null
         and (p_from is null or coalesce(q.quote_date, q.created_at::date) >= p_from)
         and (p_to is null or coalesce(q.quote_date, q.created_at::date) <= p_to)
         and (p_owner is null or q.owner_id = p_owner)
         and (p_lead is null or q.lead_id = p_lead)
      union all
      select q.id, null, q.status, coalesce(q.quote_date, q.created_at::date), q.items_amt,
             'n:' || lower(coalesce(nullif(btrim(q.to_party->>'name'), ''), '—'))
        from quotations q
       where q.status in ('sent', 'won', 'lost') and q.items_n > 0 and q.lead_id is null and p_lead is null
         and (p_from is null or coalesce(q.quote_date, q.created_at::date) >= p_from)
         and (p_to is null or coalesce(q.quote_date, q.created_at::date) <= p_to)
         and (p_owner is null or q.owner_id = p_owner)),
    -- w: the full rows of the won quotations, only for "buys most"
    w as (
      select coalesce(q.lead_id::text, 'n:' || lower(coalesce(nullif(btrim(q.to_party->>'name'), ''), '—'))) k, q.items
        from quotations q
       where tops and q.status = 'won' and q.items_n > 0
         and (p_from is null or coalesce(q.quote_date, q.created_at::date) >= p_from)
         and (p_to is null or coalesce(q.quote_date, q.created_at::date) <= p_to)
         and (p_owner is null or q.owner_id = p_owner)
         and (p_lead is null or q.lead_id = p_lead)),
    ti as (select distinct on (k) k, descr from (
             select w.k, x->>'desc' descr,
                    sum(round(case when x->>'qty' ~ '^-?\d+(\.\d+)?$' then (x->>'qty')::numeric else 0 end
                            * case when x->>'price' ~ '^-?\d+(\.\d+)?$' then (x->>'price')::numeric else 0 end, 2)) s
               from w, jsonb_array_elements(case when jsonb_typeof(w.items) = 'array' then w.items else '[]'::jsonb end) x
              where coalesce(x->>'opt', 'false') <> 'true'
              group by 1, 2) z order by k, s desc, descr),
    g as (
      select f.k, max(f.lead_id) lead_id, (array_agg(f.id order by f.d desc, f.id desc))[1] last_id,
             sum(f.amt) filter (where f.status = 'won') won_amt, count(*) filter (where f.status = 'won') won_n,
             sum(f.amt) quoted_amt, count(*) quoted_n,
             max(f.d) filter (where f.status = 'won') last_won, min(f.d) filter (where f.status = 'won') first_won
        from f group by f.k),
    t as (select coalesce(sum(won_amt), 0) won, coalesce(sum(won_n), 0) won_n, coalesce(sum(quoted_amt), 0) quoted, coalesce(sum(quoted_n), 0) quoted_n,
                 count(*) filter (where won_amt > 0) customers from g),
    mo as (select to_char(date_trunc('month', d), 'YYYY-MM') m, sum(amt) amt from f where status = 'won' group by 1 order by 1),
    c as (select g.*, ti.descr top_item, l.company, l.city, l.status::text lead_status
            from g left join ti on ti.k = g.k left join leads l on l.id = g.lead_id
           where g.won_amt > 0 or p_lead is not null
           order by g.won_amt desc nulls last, g.quoted_amt desc, g.k limit greatest(1, least(coalesce(p_limit, 300), 2000)))
    select jsonb_build_object(
      'total', (select to_jsonb(t) from t),
      'by_month', coalesce((select jsonb_agg(jsonb_build_object('m', m, 'amt', amt)) from mo), '[]'::jsonb),
      -- cname = the name on the customer's last quotation; without "buys most" it is read only when the lead's own name cannot be shown
      'customers', coalesce((select jsonb_agg(to_jsonb(c) - 'k' - 'last_id' || jsonb_build_object('cname', case when tops or c.company is null
            then coalesce((select coalesce(nullif(btrim(q.to_party->>'name'), ''), '—') from quotations q where q.id = c.last_id), '—') else c.company end)
          order by c.won_amt desc nulls last, c.quoted_amt desc, c.k) from c), '[]'::jsonb))
    into res;
    return res;
  end if;

  with q as (
    select q.id, q.lead_id, q.status, coalesce(q.quote_date, q.created_at::date) d, q.owner_id,
           coalesce(nullif(btrim(q.to_party->>'name'), ''), '—') cname, q.items
      from quotations q
     where q.status in ('sent', 'won', 'lost')
       and (qq is null or q.items_text ilike all (select '%' || w || '%' from regexp_split_to_table(qq, '\s+') w where w <> ''))
       and (p_from is null or coalesce(q.quote_date, q.created_at::date) >= p_from)
       and (p_to is null or coalesce(q.quote_date, q.created_at::date) <= p_to)
       and (p_owner is null or q.owner_id = p_owner)
       and (p_lead is null or q.lead_id = p_lead)),
  li as (
    select q.id, q.lead_id, q.status, q.d, q.owner_id, q.cname, x->>'desc' descr,
           round(case when x->>'qty' ~ '^-?\d+(\.\d+)?$' then (x->>'qty')::numeric else 0 end
               * case when x->>'price' ~ '^-?\d+(\.\d+)?$' then (x->>'price')::numeric else 0 end, 2) amt
      from q, jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) x
     where coalesce(x->>'opt', 'false') <> 'true'
       and (qq is null or not exists (select 1 from regexp_split_to_table(qq, '\s+') w where w <> '' and strpos(lower(x->>'desc'), w) = 0))),
  pk as (
    select distinct on (k) k, pc from (
      select public.prod_key(p.name) k, p.category pc, 1 o from products p where cat is not null and p.category is not null
      union all
      select public.prod_key(concat_ws(' ', p.brand, p.name)), p.category, 2 from products p where cat is not null and p.category is not null and p.brand is not null) z
     where k <> '' order by k, o),
  lc as (select li.* from li join pk on pk.k = public.prod_key(li.descr) where cat is not null and pk.pc = cat),
  f0 as (select * from li where cat is null union all select * from lc),
  f as (select f0.*, coalesce(f0.lead_id::text, 'n:' || lower(f0.cname)) k from f0),
  ti as (select distinct on (k) k, descr from (select k, descr, sum(amt) s from f where status = 'won' group by k, descr) z order by k, s desc),
  g as (
    select f.k, max(f.lead_id) lead_id,
           (array_agg(f.cname order by f.d desc))[1] cname,
           sum(f.amt) filter (where f.status = 'won') won_amt, count(distinct f.id) filter (where f.status = 'won') won_n,
           sum(f.amt) quoted_amt, count(distinct f.id) quoted_n,
           max(f.d) filter (where f.status = 'won') last_won, min(f.d) filter (where f.status = 'won') first_won
      from f group by f.k),
  t as (select coalesce(sum(won_amt), 0) won, coalesce(sum(won_n), 0) won_n, coalesce(sum(quoted_amt), 0) quoted, coalesce(sum(quoted_n), 0) quoted_n,
               count(*) filter (where won_amt > 0) customers from g),
  mo as (select to_char(date_trunc('month', d), 'YYYY-MM') m, sum(amt) amt from f where status = 'won' group by 1 order by 1)
  select jsonb_build_object(
    'total', (select to_jsonb(t) from t),
    'by_month', coalesce((select jsonb_agg(jsonb_build_object('m', m, 'amt', amt)) from mo), '[]'::jsonb),
    'customers', coalesce((select jsonb_agg(to_jsonb(c) - 'k') from (
        select g.*, ti.descr top_item, l.company, l.city, l.status::text lead_status
          from g left join ti on ti.k = g.k left join leads l on l.id = g.lead_id
         where g.won_amt > 0 or p_lead is not null
         order by g.won_amt desc nulls last, g.quoted_amt desc limit greatest(1, least(coalesce(p_limit, 300), 2000))) c), '[]'::jsonb))
  into res;
  return res;
end $function$;

revoke all on function public.customer_sales(date, date, text, text, uuid, bigint, integer, boolean) from public, anon;
grant execute on function public.customer_sales(date, date, text, text, uuid, bigint, integer, boolean) to authenticated, service_role;
