-- 177 · Autodesk customer health uses the synced subscriptions
--   adsk_subs.lead_id : which CRM customer an Autodesk subscription belongs to
--                       (admin e-mail domain = the lead's website / e-mail domain, else the same company name)
--   adsk_match()      : fills it after every sync (edge function) — Admin / Manager can run it too
--   adsk_subs read    : Admin / Manager everything; a salesperson the subscriptions of the customers they can see
--   adsk_health()     : + "asubs" (the customer's Autodesk subscriptions, current environment)
--                       + customers that only have an Autodesk subscription (no won quotation / renewal yet)

alter table public.adsk_subs add column if not exists lead_id bigint references public.leads(id) on delete set null;
alter table public.adsk_subs add column if not exists lead_how text;
create index if not exists adsk_subs_lead on public.adsk_subs (lead_id) where lead_id is not null;

create or replace function public.adsk_match(p_env text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_env text := coalesce(p_env, (select value ->> 'env' from settings where key = 'autodesk'), 'stg');
  n integer;
begin
  if auth.uid() is not null and not (select public.is_manager()) then raise exception 'Sirf Admin / Manager'; end if;
  with l as (
    select id, status::text st, lower(trim(coalesce(city, ''))) city, public.norm_company(company) nk,
           case when co_key like 'd:%' then substr(co_key, 3) end site, lower(split_part(coalesce(email, ''), '@', 2)) mail
      from leads where not coalesce(hidden, false)),
  ld as (select id, st, nk, site dom from l where site is not null
         union select id, st, nk, mail from l where mail <> '' and not public.generic_domain(mail)),
  s as (select sub_id, lower(split_part(coalesce(admin_email, ''), '@', 2)) dom, public.norm_company(company) nk, lower(trim(coalesce(city, ''))) city
          from adsk_subs where env = v_env),
  by_dom as (
    select distinct on (s.sub_id) s.sub_id, ld.id lead_id, 'email domain'::text how
      from s join ld on ld.dom = s.dom
     where s.dom <> '' and not public.generic_domain(s.dom)
     order by s.sub_id, (ld.nk = s.nk) desc, (ld.st = 'won') desc, ld.id),
  by_name as (
    select distinct on (s.sub_id) s.sub_id, l.id lead_id, 'name'::text how
      from s join l on l.nk = s.nk
     where length(s.nk) >= 5 and not exists (select 1 from by_dom d where d.sub_id = s.sub_id)
     order by s.sub_id, (l.city = s.city) desc, (l.st = 'won') desc, l.id),
  m as (select * from by_dom union all select * from by_name)
  update adsk_subs a set lead_id = m.lead_id, lead_how = m.how
    from m where a.env = v_env and a.sub_id = m.sub_id and (a.lead_id is distinct from m.lead_id or a.lead_how is distinct from m.how);
  select count(*) into n from adsk_subs where env = v_env and lead_id is not null;
  return n;
end $$;
revoke all on function public.adsk_match(text) from public, anon;
grant execute on function public.adsk_match(text) to authenticated, service_role;

drop policy if exists adsk_subs_read on public.adsk_subs;
create policy adsk_subs_read on public.adsk_subs for select to authenticated
  using ((select public.is_manager())
         or (lead_id is not null and (select public.is_active()) and exists (select 1 from public.leads l where l.id = adsk_subs.lead_id)));

create or replace function public.adsk_health(p_lead bigint default null::bigint)
 returns jsonb
 language sql
 stable
 set search_path to ''
as $function$
  with won as (
    select q.id, q.lead_id, coalesce(q.quote_date, q.created_at::date) d, q.grand_total,
           a.v, a.items
      from public.quotations q
      cross join lateral (
        select sum(coalesce((e->>'qty')::numeric, 1) * coalesce((e->>'price')::numeric, 0)) v,
               jsonb_agg(jsonb_build_object('desc', left(e->>'desc', 120), 'qty', coalesce((e->>'qty')::numeric, 1),
                                            'price', coalesce((e->>'price')::numeric, 0))) items
          from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) e
         where public.is_adsk(e->>'desc')
           and coalesce(e->>'desc', '') !~* '(^\s*(training|installation|implementation)|instead of|\moptional\M|\malternat)') a
     where q.status = 'won' and q.lead_id is not null and a.v is not null and (p_lead is null or q.lead_id = p_lead)),
  ren as (
    select r.* from public.renewals r
     where r.lead_id is not null and r.status <> 'cancelled' and (p_lead is null or r.lead_id = p_lead)
       and public.is_adsk(r.product || ' ' || coalesce(r.vendor, ''))),
  sub as (
    select s.* from public.adsk_subs s
     where s.lead_id is not null and (p_lead is null or s.lead_id = p_lead)
       and s.env = coalesce((select st.value ->> 'env' from public.settings st where st.key = 'autodesk'), 'stg')),
  ids as (select lead_id from won union select lead_id from ren union select lead_id from sub),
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
     group by 1)
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select l.id, l.company, l.city, l.area, l.owner_id, l.phone, l.contact_name, l.email, l.address, l.state, l.gstin,
           l.created_at::date created, l.last_contacted, l.tally_outstanding,
           (select jsonb_agg(jsonb_build_object('id', w.id, 'd', w.d, 'v', round(w.v)) || case when w.n <= 3 then jsonb_build_object('items', w.items) else '{}'::jsonb end order by w.d desc)
              from (select won.*, row_number() over (order by won.d desc, won.id desc) n from won where won.lead_id = l.id order by won.d desc limit 40) w) buys,
           (select round(sum(grand_total)) from public.quotations q where q.lead_id = l.id and q.status = 'won') total_all,
           (select min(coalesce(q.quote_date, q.created_at::date)) from public.quotations q where q.lead_id = l.id and q.status = 'won') first_won,
           (select jsonb_agg(jsonb_build_object('id', r.id, 'product', r.product, 'qty', r.qty, 'start', r.start_date, 'end', r.end_date,
                                                'amount', r.amount, 'status', r.status, 'renewed_to', r.renewed_to, 'quote_id', r.quote_id) order by r.end_date)
              from ren r where r.lead_id = l.id) rens,
           (select jsonb_agg(jsonb_build_object('id', s.sub_id, 'product', s.product, 'qty', s.qty, 'start', s.start_date, 'end', s.end_date,
                                                'status', s.status, 'term', s.term, 'auto', s.auto_renew, 'csn', s.cust_csn) order by s.end_date)
              from sub s where s.lead_id = l.id) asubs,
           (select jsonb_build_object('id', q.id, 'no', q.quote_no, 'status', q.status, 'd', coalesce(q.quote_date, q.created_at::date),
                                      'sent', q.sent_at, 'views', q.view_count, 'total', q.grand_total)
              from public.quotations q where q.lead_id = l.id order by q.created_at desc, q.id desc limit 1) lastq,
           (select jsonb_build_object('days', round(p.avg_days), 'n', p.n) from pay p where p.lead_id = l.id) pay,
           (select jsonb_build_object('amt', round(d.overdue), 'worst', d.worst) from due d where d.lead_id = l.id) due,
           (select jsonb_agg(jsonb_build_object('product', u.product, 'seats', u.seats, 'used', u.used, 'days', u.active_days,
                                                'last', u.last_used, 'at', u.period_end))
              from public.adsk_usage u
             where u.lead_id = l.id and u.period_end = (select max(u2.period_end) from public.adsk_usage u2 where u2.lead_id = l.id)) usage
      from public.leads l
     where l.id in (select lead_id from ids) and not coalesce(l.hidden, false)
  ) x
$function$;
