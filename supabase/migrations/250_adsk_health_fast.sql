-- 250 · Autodesk page: the same answer with much less work. Until now every opening searched every line of every won quotation for Autodesk products and
--       then read the quotations three more times for each customer (2.3 s on average, up to 4.8 s). Now an index knows the won Autodesk quotations and
--       everything is read once. It still runs as the user: everybody sees only their own customers.
create or replace function public.has_adsk(p_items jsonb) returns boolean language sql immutable parallel safe set search_path = '' as $$
  select exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) e where public.is_adsk(e->>'desc'))
$$;
create index if not exists quotations_adsk_won_idx on public.quotations (lead_id) where status = 'won' and public.has_adsk(items);

create or replace function public.adsk_health(p_lead bigint default null) returns jsonb language sql stable set search_path = '' as $$
  with won as materialized (
    select q.id, q.lead_id, coalesce(q.quote_date, q.created_at::date) d, a.v, a.items,
           row_number() over (partition by q.lead_id order by coalesce(q.quote_date, q.created_at::date) desc, q.id desc) n
      from public.quotations q
      cross join lateral (
        select sum(coalesce((e->>'qty')::numeric, 1) * coalesce((e->>'price')::numeric, 0)) v,
               jsonb_agg(jsonb_build_object('desc', left(e->>'desc', 120), 'qty', coalesce((e->>'qty')::numeric, 1),
                                            'price', coalesce((e->>'price')::numeric, 0))) items
          from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) e
         where public.is_adsk(e->>'desc')
           and coalesce(e->>'desc', '') !~* '(^\s*(training|installation|implementation)|instead of|\moptional\M|\malternat)') a
     where q.status = 'won' and public.has_adsk(q.items) and q.lead_id is not null and a.v is not null and (p_lead is null or q.lead_id = p_lead)),
  ren as materialized (
    select r.* from public.renewals r
     where r.lead_id is not null and r.status <> 'cancelled' and (p_lead is null or r.lead_id = p_lead)
       and public.is_adsk(r.product || ' ' || coalesce(r.vendor, ''))),
  sub as materialized (
    select s.* from public.adsk_subs s
     where s.lead_id is not null and (p_lead is null or s.lead_id = p_lead)
       and s.env = coalesce((select st.value ->> 'env' from public.settings st where st.key = 'autodesk'), 'stg')),
  ids as materialized (select lead_id from won union select lead_id from ren union select lead_id from sub),
  buy as (
    select w.lead_id, jsonb_agg(jsonb_build_object('id', w.id, 'd', w.d, 'v', round(w.v)) || case when w.n <= 3 then jsonb_build_object('items', w.items) else '{}'::jsonb end order by w.n) j
      from won w where w.n <= 40 group by 1),
  quo as (                                   -- all quotations of these customers, once: total won, first won, the newest one
    select q.lead_id, round(sum(q.grand_total) filter (where q.status = 'won')) total_all,
           min(coalesce(q.quote_date, q.created_at::date)) filter (where q.status = 'won') first_won,
           (array_agg(jsonb_build_object('id', q.id, 'no', q.quote_no, 'status', q.status, 'd', coalesce(q.quote_date, q.created_at::date),
                                         'sent', q.sent_at, 'views', q.view_count, 'total', q.grand_total) order by q.created_at desc, q.id desc))[1] lastq
      from public.quotations q where q.lead_id in (select lead_id from ids) group by 1),
  rn as (
    select r.lead_id, jsonb_agg(jsonb_build_object('id', r.id, 'product', r.product, 'qty', r.qty, 'start', r.start_date, 'end', r.end_date,
                                                   'amount', r.amount, 'status', r.status, 'renewed_to', r.renewed_to, 'quote_id', r.quote_id) order by r.end_date, r.id) j
      from ren r group by 1),
  sb as (
    select s.lead_id, jsonb_agg(jsonb_build_object('id', s.sub_id, 'product', s.product, 'qty', s.qty, 'start', s.start_date, 'end', s.end_date,
                                                   'status', s.status, 'term', s.term, 'auto', s.auto_renew, 'csn', s.cust_csn) order by s.end_date, s.sub_id) j
      from sub s group by 1),
  pay as (
    select i.lead_id,
           sum((p.paid_on - i.invoice_date) * p.amount) / nullif(sum(p.amount), 0) avg_days,
           count(*) n
      from public.payments p join public.invoices i on i.id = p.invoice_id
     where not i.cancelled and p.paid_on >= current_date - 730 and i.lead_id in (select lead_id from ids)
     group by 1),
  due as (
    select b.lead_id, sum(b.balance) overdue, max(current_date - b.due_date) worst
      from public.invoice_balances b
     where b.pay_status = 'overdue' and b.lead_id in (select lead_id from ids)
     group by 1),
  usg as (                                   -- the newest usage report of each customer
    select u.lead_id, jsonb_agg(jsonb_build_object('product', u.product, 'seats', u.seats, 'used', u.used, 'days', u.active_days,
                                                   'last', u.last_used, 'at', u.period_end) order by u.id) j
      from (select x.*, max(x.period_end) over (partition by x.lead_id) newest from public.adsk_usage x where x.lead_id in (select lead_id from ids)) u
     where u.period_end = u.newest group by 1)
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select l.id, l.company, l.city, l.area, l.owner_id, l.phone, l.contact_name, l.email, l.address, l.state, l.gstin,
           l.created_at::date created, l.last_contacted, l.tally_outstanding,
           buy.j buys, quo.total_all, quo.first_won, rn.j rens, sb.j asubs, quo.lastq,
           case when pay.lead_id is not null then jsonb_build_object('days', round(pay.avg_days), 'n', pay.n) end pay,
           case when due.lead_id is not null then jsonb_build_object('amt', round(due.overdue), 'worst', due.worst) end due,
           usg.j usage
      from public.leads l
      left join buy on buy.lead_id = l.id left join quo on quo.lead_id = l.id left join rn on rn.lead_id = l.id left join sb on sb.lead_id = l.id
      left join pay on pay.lead_id = l.id left join due on due.lead_id = l.id left join usg on usg.lead_id = l.id
     where l.id in (select lead_id from ids) and not coalesce(l.hidden, false)
     order by l.id
  ) x
$$;
