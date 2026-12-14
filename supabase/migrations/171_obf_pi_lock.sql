-- 171: one request at a time per quotation for OBF and proforma creation.
-- Load test found two people (or a double click) at the same moment made duplicate OBFs / proformas.
-- Same pattern quote_revise already uses.

CREATE OR REPLACE FUNCTION public.obf_make(p_quote bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pf_lines record; q quotations; l leads; t text; v_id bigint; pay record;
begin
  perform pg_advisory_xact_lock(hashtext('obf_make:' || p_quote));
  select id into v_id from obfs where quotation_id = p_quote and status in ('draft', 'pending', 'approved', 'rejected') order by id desc limit 1;
  if v_id is not null then return v_id; end if;
  select * into q from quotations where id = p_quote;
  if not found then raise exception 'Quotation nahi mili'; end if;
  -- the customer approved only some lines (a proforma went out) → the order is those lines
  select items, subtotal, tax_total, grand_total into pf_lines from proformas
   where quotation_id = q.id and status in ('sent', 'paid') order by id desc limit 1;
  if found then q.items := pf_lines.items; q.subtotal := pf_lines.subtotal; q.tax_total := pf_lines.tax_total; q.grand_total := pf_lines.grand_total; end if;
  if q.lead_id is not null then select * into l from leads where id = q.lead_id; end if;
  select name into t from quote_templates where id = q.terms_tpl;
  select * into pay from public.obf_pay_info(q.lead_id);
  perform set_config('crm.sys', 'on', true);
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
    coalesce((select jsonb_agg(jsonb_build_object('desc', e->>'desc', 'details', coalesce(e->>'details', ''), 'unit', coalesce(e->>'unit', ''),
                                                  'rate', coalesce((e->>'price')::numeric, 0), 'qty', coalesce((e->>'qty')::numeric, 0),
                                                  'tax', coalesce((e->>'tax')::numeric, 0), 'hsn', coalesce(e->>'hsn', ''),
                                                  'cost', null, 'vendor', '', 'remarks', '') order by n)
                from jsonb_array_elements(q.items) with ordinality x(e, n)
               where not coalesce(e->'opt' = 'true'::jsonb, false)), '[]'::jsonb),
    q.subtotal, q.tax_total, q.grand_total, q.payment_terms, pay.outstanding, pay.history, q.owner_id,
    case when q.ref ~* '^\s*po\b' then left(q.ref, 80) end)
  returning id into v_id;
  perform set_config('crm.sys', 'off', true);
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.proforma_make(p_quote bigint, p_pick integer[], p_email bigint DEFAULT NULL::bigint)
 RETURNS proformas
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q quotations; inc jsonb; sel jsonb := '[]'::jsonb; i int; it jsonb; qty numeric; pr numeric; tx numeric;
        sub numeric := 0; tax numeric := 0; grand numeric; pi proformas;
begin
  perform pg_advisory_xact_lock(hashtext('proforma_make:' || p_quote));
  if auth.uid() is null or not public.is_active() then raise exception 'Permission denied'; end if;
  select * into q from quotations where id = p_quote;
  if not found then raise exception 'Quotation nahi mili'; end if;
  if not (public.is_manager() or q.owner_id = auth.uid()
          or exists (select 1 from leads l where l.id = q.lead_id and l.owner_id = auth.uid())) then
    raise exception 'Ye quotation aapki nahi hai';
  end if;
  select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into inc
    from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) with ordinality t(x, o)
   where coalesce(x->>'opt', 'false') <> 'true';
  p_pick := array(select distinct v from unnest(coalesce(p_pick, '{}')) v where v between 1 and jsonb_array_length(inc) order by v);
  if cardinality(p_pick) = 0 then raise exception 'Koi item nahi chuna'; end if;

  select * into pi from proformas
   where quotation_id = q.id and picked = p_pick and email_id is not distinct from p_email and status <> 'cancelled'
   order by id desc limit 1;
  if found then return pi; end if;

  foreach i in array p_pick loop
    it := (inc -> (i - 1)) || jsonb_build_object('sr', i);
    qty := case when it->>'qty' ~ '^-?\d+(\.\d+)?$' then (it->>'qty')::numeric else 0 end;
    pr  := case when it->>'price' ~ '^-?\d+(\.\d+)?$' then (it->>'price')::numeric else 0 end;
    tx  := case when it->>'tax' ~ '^-?\d+(\.\d+)?$' then (it->>'tax')::numeric else 0 end;
    sub := sub + round(qty * pr, 2);
    tax := tax + round(round(qty * pr, 2) * tx / 100, 2);
    sel := sel || jsonb_build_array(it);
  end loop;
  grand := sub + tax;
  if coalesce(q.round_off, true) then grand := round(grand); end if;

  insert into proformas(pi_no, quotation_id, lead_id, email_id, picked, items, to_party, subtotal, tax_total, grand_total, owner_id)
  values (q.quote_no,
          q.id, q.lead_id, p_email, p_pick, sel, q.to_party, sub, tax, grand, auth.uid())
  returning * into pi;

  if q.lead_id is not null then
    insert into activities(lead_id, user_id, kind, body)
    values (q.lead_id, auth.uid(), 'system', '📄 Proforma banaya — quotation ' || q.quote_no || ' ke item ' || array_to_string(p_pick, ', ')
            || ' (₹' || to_char(grand, 'FM99,99,99,99,990') || ' GST ke saath)' || case when p_email is not null then ', customer ke mail se' else '' end);
  end if;
  return pi;
end $function$;
