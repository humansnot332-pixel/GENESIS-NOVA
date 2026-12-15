-- 172: Reports → Sales. Team-wise, salesperson-wise, product-wise and month-wise sales in one call.
-- Sales = WON quotations, without GST, line by line (same rule as the Sales page / customer_sales),
-- dated by quote date. Runs with the caller's rights: database rules decide what each person sees.

-- a product line → its family ("AutoCAD LT 2023 Commercial New…" and "AutoCAD LT … Renewal" are both "AutoCAD LT")
create or replace function public.prod_family(p text) returns text
language sql immutable parallel safe set search_path = pg_catalog as $$
  select case
    when p is null or btrim(p) = '' then 'Other'
    when p ~* 'architecture.{0,3}engineering|\maec\M' then 'AEC Collection'
    when p ~* 'product design|\mpdmc\M' then 'Product Design Collection'
    when p ~* 'media.{0,5}entertainment|\mm&e\M' then 'M&E Collection'
    when p ~* 'revit lt suite|autocad revit lt' then 'AutoCAD Revit LT Suite'
    when p ~* 'autocad lt' then 'AutoCAD LT'
    when p ~* 'civil ?3d' then 'Civil 3D'
    when p ~* 'autocad' then 'AutoCAD'
    when p ~* 'revit' then 'Revit'
    when p ~* 'sketch ?up' then 'SketchUp'
    when p ~* '3ds ?max' then '3ds Max'
    when p ~* '\mmaya\M' then 'Maya'
    when p ~* 'bim ?collab|bim ?360|construction cloud|\macc\M' then 'BIM Collaborate / ACC'
    when p ~* 'navisworks' then 'Navisworks'
    when p ~* 'inventor' then 'Inventor'
    when p ~* 'fusion' then 'Fusion'
    when p ~* 'v-?ray|chaos|enscape|lumion|twinmotion|corona' then 'Rendering software'
    when p ~* 'microsoft|office ?365|\mm365\M|windows|exchange' then 'Microsoft'
    when p ~* 'adobe|acrobat|photoshop|creative cloud' then 'Adobe'
    when p ~* 'annual maintenance|\mamc\M' then 'AMC'
    when p ~* 'workstation' then 'Workstation'
    when p ~* 'laptop|notebook' then 'Laptop'
    when p ~* 'desktop|\mcpu\M|computer' then 'Desktop'
    when p ~* 'monitor' then 'Monitor'
    when p ~* 'printer|plotter|scanner' then 'Printer / Plotter'
    when p ~* 'switch|router|firewall|access point|wi-?fi|network|\mnas\M|\mups\M|server' then 'Networking & Server'
    when p ~* '\mram\M|\mssd\M|\mhdd\M|hard ?disk|graphic|\mgpu\M|keyboard|mouse' then 'Parts & accessories'
    when p ~* 'engineer|installation|implementation|training|service|support|visit' then 'Services'
    else 'Other' end
$$;

create or replace function public.prod_family_cat(f text) returns text
language sql immutable parallel safe set search_path = pg_catalog as $$
  select case
    when f in ('AEC Collection', 'Product Design Collection', 'M&E Collection', 'AutoCAD Revit LT Suite', 'AutoCAD LT', 'Civil 3D', 'AutoCAD',
               'Revit', '3ds Max', 'Maya', 'BIM Collaborate / ACC', 'Navisworks', 'Inventor', 'Fusion') then 'Autodesk'
    when f in ('SketchUp', 'Rendering software', 'Microsoft', 'Adobe') then 'Other software'
    when f in ('Workstation', 'Laptop', 'Desktop', 'Monitor', 'Printer / Plotter', 'Networking & Server', 'Parts & accessories') then 'Hardware'
    when f in ('AMC', 'Services') then 'Services & AMC'
    else 'Other' end
$$;

create or replace function public.sales_report(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  res jsonb;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  fy0 date := make_date(extract(year from today)::int - case when extract(month from today) < 4 then 1 else 0 end, 4, 1);  -- this FY's 1 April
  len int; pf date; pt date;
  cm date := date_trunc('month', today)::date;                 -- this month's 1st
  nm date := (date_trunc('month', today) + interval '1 month')::date;   -- next month: the plan is for it
  m12 date := (date_trunc('month', today) - interval '12 months')::date;  -- the last 12 full months
begin
  if auth.uid() is null or not public.is_active() then raise exception 'Permission denied'; end if;
  -- the period just before, of the same length, and the same period a year earlier (for the growth arrows)
  if p_from is not null then
    len := coalesce(p_to, today) - p_from + 1;
    pf := p_from - len; pt := p_from - 1;
  end if;

  with w as (   -- every won line the caller may see, with who sold it
    select q.id, coalesce(q.quote_date, q.created_at::date) d, q.lead_id,
           coalesce(nullif(btrim(q.to_party->>'name'), ''), '—') cname,
           coalesce(q.lead_id::text, 'n:' || lower(coalesce(nullif(btrim(q.to_party->>'name'), ''), '—'))) ck,
           q.owner_id, q.erp_by,
           x->>'desc' descr,
           round(case when x->>'qty' ~ '^-?\d+(\.\d+)?$' then (x->>'qty')::numeric else 0 end
               * case when x->>'price' ~ '^-?\d+(\.\d+)?$' then (x->>'price')::numeric else 0 end, 2) amt
      from quotations q, jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) x
     where q.status = 'won' and coalesce(x->>'opt', 'false') <> 'true'),
  -- old ERP sales carry the seller's name only: match it to a CRM user by full name when there is one
  pm as (select public.name_key(full_name) n, (array_agg(id order by active desc, created_at))[1] id from profiles where public.name_key(full_name) is not null group by 1),
  wp as (select w.*, coalesce(w.owner_id, pm.id) uid from w left join pm on pm.n = w.erp_by),
  f as (select * from wp where (p_from is null or d >= p_from) and (p_to is null or d <= p_to)),
  fam as (select f.*, public.prod_family(f.descr) fm, f.descr ~* 'renew' ren from f),
  per as (
    select coalesce(fam.uid::text, 'erp:' || coalesce(fam.erp_by, '?')) k, fam.uid, max(fam.erp_by) erp_by,
           sum(amt) amt, count(distinct id) n, count(distinct ck) cust
      from fam group by 1, 2),
  tot as (select coalesce(sum(amt), 0) amt, count(distinct id) n, count(distinct ck) cust from f),
  mo as (select to_char(date_trunc('month', d), 'YYYY-MM') m, sum(amt) amt, count(distinct id) n
           from wp where d >= (fy0 - interval '2 years')::date and d <= today group by 1)
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'fy_start', fy0,
    'total', (select to_jsonb(tot) from tot),
    'prev', case when p_from is null then null else (select coalesce(sum(amt), 0) from wp where d between pf and pt) end,
    'ly', case when p_from is null then null else (select coalesce(sum(amt), 0) from wp
             where d between (p_from - interval '1 year')::date and (coalesce(p_to, today) - interval '1 year')::date) end,
    'people', coalesce((select jsonb_agg(jsonb_build_object('uid', per.uid, 'erp', per.erp_by, 'team_id', pr.team_id, 'active', pr.active,
                                                             'amt', per.amt, 'n', per.n, 'cust', per.cust) order by per.amt desc)
                          from per left join profiles pr on pr.id = per.uid), '[]'::jsonb),
    'families', coalesce((select jsonb_agg(z order by z.amt desc) from (
        select fm fam, public.prod_family_cat(fm) cat, sum(amt) amt, count(distinct id) n,
               coalesce(sum(amt) filter (where ren), 0) renew, count(distinct ck) cust
          from fam group by fm) z), '[]'::jsonb),
    'customers', coalesce((select jsonb_agg(z) from (
        select max(lead_id) lead_id, (array_agg(cname order by d desc))[1] name, sum(amt) amt, count(distinct id) n
          from f group by ck order by sum(amt) desc limit 10) z), '[]'::jsonb),
    'months', coalesce((select jsonb_agg(jsonb_build_object('m', m, 'amt', amt, 'n', n) order by m) from mo), '[]'::jsonb),
    -- next month's plan: renewals that fall due then (sure business) + who / what sold in the last 12 full months
    'plan', jsonb_build_object(
      'month', to_char(nm, 'YYYY-MM'),
      'ren_n', (select count(*) from renewals r where r.status in ('active', 'unconfirmed') and r.end_date >= nm and r.end_date < (nm + interval '1 month')::date),
      'ren_amt', (select coalesce(sum(r.amount), 0) from renewals r where r.status in ('active', 'unconfirmed') and r.end_date >= nm and r.end_date < (nm + interval '1 month')::date),
      'ren_noamt', (select count(*) from renewals r where r.status in ('active', 'unconfirmed') and r.end_date >= nm and r.end_date < (nm + interval '1 month')::date and coalesce(r.amount, 0) = 0),
      'fam12', coalesce((select jsonb_agg(z order by z.amt desc) from (
          select public.prod_family(descr) fam, sum(amt) amt from wp where d >= m12 and d < cm group by 1) z), '[]'::jsonb),
      'ppl12', coalesce((select jsonb_agg(jsonb_build_object('uid', z.uid, 'erp', z.erp_by, 'amt', z.amt, 'active', pr.active, 'team_id', pr.team_id) order by z.amt desc)
          from (select uid, max(erp_by) erp_by, sum(amt) amt from wp where d >= m12 and d < cm group by uid, case when uid is null then erp_by end) z
          left join profiles pr on pr.id = z.uid), '[]'::jsonb)))
  into res;
  return res;
end $$;

revoke all on function public.sales_report(date, date) from public, anon;
grant execute on function public.sales_report(date, date) to authenticated;
