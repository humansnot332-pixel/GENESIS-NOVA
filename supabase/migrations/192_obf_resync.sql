-- OBF from a quotation: when the quotation's OBF is still a draft (or was rejected) and the quotation was
-- changed after it, "OBF" refreshes the OBF's lines from the saved quotation instead of reopening the old lines.
-- Cost / vendor / remarks already filled on a line are kept for the same item (matched by description).
-- An OBF with the Director (pending) or approved is never touched.
create or replace function public.obf_make(p_quote bigint)
 returns bigint language plpgsql security definer set search_path to 'public' as $function$
declare pf_lines record; q quotations; l leads; t text; v_id bigint; pay record; ex obfs; v_items jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('obf_make:' || p_quote));
  select * into q from quotations where id = p_quote;
  if not found then raise exception 'Quotation nahi mili'; end if;
  select * into ex from obfs where quotation_id = p_quote and status in ('draft', 'pending', 'approved', 'rejected') order by id desc limit 1;
  if found and (ex.status not in ('draft', 'rejected') or q.updated_at <= ex.updated_at) then return ex.id; end if;
  -- the customer approved only some lines (a proforma went out) → the order is those lines
  select items, subtotal, tax_total, grand_total into pf_lines from proformas
   where quotation_id = q.id and status in ('sent', 'paid') order by id desc limit 1;
  if found then q.items := pf_lines.items; q.subtotal := pf_lines.subtotal; q.tax_total := pf_lines.tax_total; q.grand_total := pf_lines.grand_total; end if;
  v_items := coalesce((select jsonb_agg(jsonb_build_object('desc', e->>'desc', 'details', coalesce(e->>'details', ''), 'unit', coalesce(e->>'unit', ''),
                                                  'rate', coalesce((e->>'price')::numeric, 0), 'qty', coalesce((e->>'qty')::numeric, 0),
                                                  'tax', coalesce((e->>'tax')::numeric, 0), 'hsn', coalesce(e->>'hsn', ''),
                                                  'cost', o->'cost', 'vendor', coalesce(o->>'vendor', ''), 'remarks', coalesce(o->>'remarks', '')) order by n)
                from jsonb_array_elements(q.items) with ordinality x(e, n)
                left join lateral (select oi from jsonb_array_elements(coalesce(ex.items, '[]'::jsonb)) oi
                                    where lower(btrim(oi->>'desc')) = lower(btrim(e->>'desc')) limit 1) m(o) on true
               where not coalesce(e->'opt' = 'true'::jsonb, false)), '[]'::jsonb);
  perform set_config('crm.sys', 'on', true);
  if ex.id is not null then
    update obfs o set items = v_items, subtotal = tt.sub, tax_total = tt.tax, grand_total = tt.grand,
                      cost_total = tt.cost, contribution = tt.sub - tt.cost
      from public.obf_totals(v_items, ex.extra_charges) tt
     where o.id = ex.id;
    perform set_config('crm.sys', 'off', true);
    return ex.id;
  end if;
  if q.lead_id is not null then select * into l from leads where id = q.lead_id; end if;
  select name into t from quote_templates where id = q.terms_tpl;
  select * into pay from public.obf_pay_info(q.lead_id);
  insert into obfs(quotation_id, lead_id, status, category, customer, items, subtotal, tax_total, grand_total, payment_terms,
                   prev_outstanding, payment_history, owner_id, po_no)
  values (q.id, q.lead_id, 'draft',
    case when t ilike 'Software%' then 'S/W' when t ilike 'Hardware%' then 'H/W' when t ilike 'AMC%' then 'AMC'
         when t ilike 'Networking%' then 'Networking / Security' when t ilike 'Services%' then 'Services' else null end,
    jsonb_build_object(
      'name', q.to_party->>'name',
      'address', concat_ws(', ', nullif(q.to_party->>'address', ''), nullif(q.to_party->>'state', '')),
      'gstin', coalesce(nullif(q.to_party->>'gstin', ''), l.gstin),
      'end_user', coalesce(nullif(q.to_party->>'contact', ''), l.contact_name),
      'delivery_address', coalesce(q.site->>'address', ''),
      'contact', jsonb_build_object('name', coalesce(nullif(q.to_party->>'contact', ''), l.contact_name),
                                    'email', coalesce(nullif(q.to_party->>'email', ''), l.email),
                                    'mobile', coalesce(nullif(q.to_party->>'phone', ''), l.phone),
                                    'tel', coalesce(l.alt_phones[1], ''))),
    v_items, q.subtotal, q.tax_total, q.grand_total, q.payment_terms, pay.outstanding, pay.history, q.owner_id,
    case when q.ref ~* '^\s*po\b' then left(q.ref, 80) end)
  returning id into v_id;
  perform set_config('crm.sys', 'off', true);
  return v_id;
end $function$;
