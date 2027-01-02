-- External OBF and external vendor PO: made by hand ("+ OBF" / "+ Vendor PO"), without a quotation / without an OBF.
--   Until now an OBF could only come from a quotation and a vendor PO only from an approved OBF (there is no insert right on either
--   table, on purpose). These two functions are the only other way in; everything after that is the same road as before:
--   OBF -> Director -> order -> vendor POs -> invoice, and PO -> mail / WhatsApp -> goods received.

-- their own number series: EXT-0001 (the other OBFs carry the number of their quotation). Vendor POs stay in the one PO series.
create sequence if not exists public.obf_ext_seq;
revoke all on sequence public.obf_ext_seq from public, anon, authenticated;

-- may I open this page (and so make its papers)? The pages ticked by the Admin, else the role's own (same list as ROLE_PAGES in main.js)
create or replace function public.may_make(p_page text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select public.session_ok() and exists (
    select 1 from profiles p where p.id = auth.uid() and p.active
       and (p.role = 'admin' or case when p.pages is not null then p_page = any(p.pages)
            else p.role::text = any(case p_page when 'obf' then array['manager', 'backend', 'sales', 'telecaller', 'presales']
                                               when 'purchase' then array['manager', 'backend', 'sales'] else '{}'::text[] end) end))
$function$;
revoke all on function public.may_make(text) from public, anon;
grant execute on function public.may_make(text) to authenticated, service_role;

-- make (p_id null) or change a draft OBF that has no quotation. p_lead = the customer picked from the CRM (null = only a name)
create or replace function public.obf_ext_save(p_id bigint, p_lead bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare o obfs; v_lead bigint := p_lead; v_items jsonb := p->'items'; v_extra numeric; tt record; pay record;
begin
  if not public.may_make('obf') then raise exception 'Permission denied'; end if;
  if jsonb_typeof(p->'customer') is distinct from 'object' or jsonb_typeof(v_items) is distinct from 'array'
     or jsonb_array_length(v_items) > 200 or octet_length(p::text) > 400000 then raise exception 'OBF ka data galat hai'; end if;
  if btrim(coalesce(p->'customer'->>'name', '')) = '' then raise exception 'Customer ka naam likho'; end if;
  if p_id is not null then
    select * into o from obfs where id = p_id for update;
    if not found or o.quotation_id is not null or not (public.sees_all() or o.owner_id = any(public.my_people())) then raise exception 'Permission denied'; end if;
    if o.status not in ('draft', 'rejected') then raise exception 'Director ko bheja hua OBF badla nahi ja sakta'; end if;
  end if;
  -- somebody else's customer: the OBF is made with the name only (no link, so nothing of that customer's payments is shown)
  if v_lead is not null and v_lead is distinct from o.lead_id and not public.can_bill_lead(v_lead) then v_lead := null; end if;
  v_extra := greatest(coalesce((p->>'extra_charges')::numeric, 0), 0);
  select * into tt from public.obf_totals(v_items, v_extra);

  if p_id is null then
    insert into obfs(obf_no, lead_id, status, owner_id, customer, items) values (
      'EXT-' || lpad(nextval('obf_ext_seq')::text, 4, '0'), v_lead, 'draft', auth.uid(), p->'customer', v_items) returning * into o;
  end if;
  if v_lead is distinct from o.lead_id or p_id is null then      -- what the customer still owes, as on every other OBF
    select * into pay from public.obf_pay_info(v_lead);
    perform set_config('crm.sys', 'on', true);
    update obfs set lead_id = v_lead, prev_outstanding = pay.outstanding, payment_history = pay.history where id = o.id;
    perform set_config('crm.sys', 'off', true);
  end if;
  update obfs set obf_date = coalesce((p->>'obf_date')::date, obf_date), category = nullif(p->>'category', ''), po_no = nullif(btrim(p->>'po_no'), ''),
         po_date = (p->>'po_date')::date, customer_po_ok = coalesce((p->>'customer_po_ok')::boolean, false), customer = p->'customer', items = v_items,
         extra_charges = v_extra, subtotal = tt.sub, tax_total = tt.tax, grand_total = tt.grand,
         commission = (p->>'commission')::numeric, commission_to = nullif(p->>'commission_to', ''), payment_terms = nullif(p->>'payment_terms', ''),
         vendor_po = nullif(p->>'vendor_po', ''), payment_note = nullif(p->>'payment_note', ''), remarks = nullif(p->>'remarks', '')
   where id = o.id;
  return jsonb_build_object('id', o.id, 'obf_no', o.obf_no, 'lead_id', v_lead);
end $function$;
revoke all on function public.obf_ext_save(bigint, bigint, jsonb) from public, anon;
grant execute on function public.obf_ext_save(bigint, bigint, jsonb) to authenticated, service_role;

-- make (p_id null) or change a draft vendor PO that has no OBF. A vendor name that is not in the list is added to it, as vpo_make() does
create or replace function public.vpo_ext_save(p_id bigint, p jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare o purchase_orders; v vendors; d jsonb := coalesce(p->'vendor', '{}'::jsonb); v_items jsonb := p->'items'; v_name text := left(btrim(coalesce(p->>'vendor_name', '')), 120);
        tt record; co jsonb;
begin
  if not public.may_make('purchase') then raise exception 'Permission denied'; end if;
  if jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(v_items) is distinct from 'array'
     or jsonb_array_length(v_items) > 200 or octet_length(p::text) > 400000 then raise exception 'PO ka data galat hai'; end if;
  if v_name !~ '[A-Za-z]' then raise exception 'Vendor ka naam likho'; end if;
  if jsonb_array_length(v_items) = 0 then raise exception 'PO mein koi item nahi hai'; end if;
  if p_id is not null then
    select * into o from purchase_orders where id = p_id for update;
    if not found or o.obf_id is not null or not (public.sees_all() or o.owner_id = any(public.my_people())) then raise exception 'Permission denied'; end if;
    if o.status <> 'draft' then raise exception 'Bheja hua PO badla nahi ja sakta'; end if;
  end if;
  select * into v from vendors where lower(btrim(name)) = lower(v_name);
  if not found then insert into vendors(name) values (v_name) returning * into v; end if;
  -- only what was filled in: an empty box never wipes what the vendor list already knows
  update vendors set contact = coalesce(nullif(btrim(d->>'contact'), ''), contact), email = coalesce(nullif(btrim(d->>'email'), ''), email),
         phone = coalesce(nullif(btrim(d->>'phone'), ''), phone), gstin = coalesce(nullif(btrim(d->>'gstin'), ''), gstin),
         address = coalesce(nullif(btrim(d->>'address'), ''), address), updated_at = now()
   where id = v.id;
  select * into tt from public.obf_totals(v_items, 0);
  if p_id is null then
    select value into co from settings where key = 'company';
    insert into purchase_orders(po_no, vendor_id, vendor_name, items, subtotal, tax_total, grand_total, deliver_to, terms, notes, expected_at, owner_id)
    values ('PO/' || to_char(now() at time zone 'Asia/Kolkata', 'YY') || '/' || lpad(nextval('vpo_no_seq')::text, 4, '0'), v.id, v.name, v_items, tt.sub, tt.tax, tt.grand,
            left(coalesce(nullif(btrim(p->>'deliver_to'), ''), concat_ws(', ', co->>'name', co->>'address')), 500), coalesce(nullif(btrim(p->>'terms'), ''), 'As agreed'),
            nullif(btrim(p->>'notes'), ''), (p->>'expected_at')::date, auth.uid()) returning * into o;
  else
    update purchase_orders set vendor_id = v.id, vendor_name = v.name, items = v_items, subtotal = tt.sub, tax_total = tt.tax, grand_total = tt.grand,
           deliver_to = nullif(btrim(p->>'deliver_to'), ''), terms = nullif(btrim(p->>'terms'), ''), notes = nullif(btrim(p->>'notes'), ''), expected_at = (p->>'expected_at')::date
     where id = p_id returning * into o;
  end if;
  return jsonb_build_object('id', o.id, 'po_no', o.po_no, 'vendor_id', v.id);
end $function$;
revoke all on function public.vpo_ext_save(bigint, jsonb) from public, anon;
grant execute on function public.vpo_ext_save(bigint, jsonb) to authenticated, service_role;

-- Orders page: the order of an external OBF may have no CRM customer → its name comes from the OBF
create or replace function public.orders_page(p_from date default null, p_to date default null) returns jsonb
language sql stable set search_path to 'public' as $function$
  with t as (select p_from::timestamp at time zone 'Asia/Kolkata' f, (p_to + 1)::timestamp at time zone 'Asia/Kolkata' e),
  inv as materialized (
    select * from invoice_balances where (p_from is null or invoice_date >= p_from) and (p_to is null or invoice_date <= p_to)
     order by invoice_date desc, id desc limit 2000),
  ord as materialized (
    select o.* from orders o, t where (t.f is null or o.created_at >= t.f) and (t.e is null or o.created_at < t.e)
     order by o.created_at desc, o.id desc limit 1000),
  pay as (
    select amount from payments where (p_from is null or paid_on >= p_from) and (p_to is null or paid_on <= p_to) limit 5000)
  select jsonb_build_object(
    'inv',   coalesce((select jsonb_agg(to_jsonb(inv) order by inv.invoice_date desc, inv.id desc) from inv), '[]'::jsonb),
    'ord',   coalesce((select jsonb_agg(to_jsonb(ord) order by ord.created_at desc, ord.id desc) from ord), '[]'::jsonb),
    'pay',   (select jsonb_build_object('n', count(*), 'sum', coalesce(sum(amount), 0)) from pay),
    'leads', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'company', l.company)) from leads l
                        where l.id in (select lead_id from inv union select lead_id from ord)), '[]'::jsonb),
    'obfn',  coalesce((select jsonb_object_agg(b.order_id, b.customer->>'name') from obfs b
                        where b.order_id in (select id from ord where lead_id is null)), '{}'::jsonb))
$function$;
revoke all on function public.orders_page(date, date) from public, anon;
grant execute on function public.orders_page(date, date) to authenticated, service_role;
