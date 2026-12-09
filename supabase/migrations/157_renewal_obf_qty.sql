-- 157 (DB only, 9 Dec 2026): renewal OBF approval → next term takes the qty / seats from the approved OBF line
-- (5 seats renewed as 8 → next term shows 8, not 5). Amount: one-line OBF = its subtotal (unchanged);
-- more lines = only the renewal product's line. Rest of obf_decide unchanged.
CREATE OR REPLACE FUNCTION public.obf_decide(p_id bigint, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o obfs; q quotations; me_name text; v_order bigint; v_order_no text; v_note text := nullif(btrim(coalesce(p_note, '')), ''); a jsonb; v_ren bigint; v_po int := 0;
        it jsonb; ri jsonb; v_end date; v_names text := ''; v_new int := 0; v_qty numeric; v_rate numeric; v_prod text;
        v_rn renewals; v_line jsonb; v_lq numeric; v_lr numeric;
begin
  if not public.is_obf_approver() then raise exception 'Sirf Director / Admin OBF approve kar sakte hain'; end if;
  select * into o from obfs where id = p_id for update;
  if not found then raise exception 'OBF nahi mila'; end if;
  if o.status <> 'pending' then raise exception 'Ye OBF approval ke liye pending nahi hai'; end if;
  if not p_approve and v_note is null then raise exception 'Wapas bhejne ki wajah likho'; end if;
  select full_name into me_name from profiles where id = auth.uid();
  perform set_config('crm.sys', 'on', true);
  if p_approve then
    insert into orders(quotation_id, lead_id, po_number, po_date, amount, status, notes, owner_id)
    values (o.quotation_id, o.lead_id, left(o.po_no, 80), o.po_date, o.grand_total, 'open',
            left('OBF ' || o.obf_no || ' approved by ' || coalesce(me_name, 'Director') || coalesce(' — ' || v_note, ''), 2000), o.owner_id)
    returning id, order_no into v_order, v_order_no;
    update obfs set status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = v_note, order_id = v_order where id = p_id;
    if o.quotation_id is not null then
      update quotations set status = 'won' where id = o.quotation_id returning * into q;
    end if;
    if o.lead_id is not null then
      update leads set status = 'won', deal_value = o.grand_total where id = o.lead_id;
      insert into activities(lead_id, kind, body) values (o.lead_id, 'system',
        '✅ OBF ' || o.obf_no || ' approved by ' || coalesce(me_name, 'Director') || ' — order ' || v_order_no || ' (₹' || to_char(o.grand_total, 'FM99,99,99,999') || ')');
      if q.renewal_id is not null then
        -- a renewal quotation → this term is renewed and the next one starts (its reminders follow by themselves)
        -- v220: the next term takes the seats / qty the customer actually bought (the approved OBF line for this
        -- product), not the old term's qty. The renewal's own line = the item that names the product, else the only item.
        select rn.* into v_rn from renewals rn where rn.id = q.renewal_id and rn.status = 'active';
        if found then
          v_line := null; v_lq := null; v_lr := null;
          select e.value into v_line from jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) e
           where coalesce(btrim(v_rn.product), '') <> ''
             and position(lower(btrim(v_rn.product)) in lower(concat_ws(' ', e.value->>'desc', e.value->>'details'))) > 0
           limit 1;
          if v_line is null and jsonb_array_length(coalesce(o.items, '[]'::jsonb)) = 1 then v_line := o.items->0; end if;
          if btrim(coalesce(v_line->>'qty', '')) ~ '^\d+(\.\d+)?$' then v_lq := nullif(btrim(v_line->>'qty')::numeric, 0); end if;
          if btrim(coalesce(v_line->>'rate', v_line->>'price', '')) ~ '^\d+(\.\d+)?$' then v_lr := btrim(coalesce(v_line->>'rate', v_line->>'price'))::numeric; end if;
          insert into renewals(lead_id, product, kind, qty, start_date, end_date, amount, vendor, notes, status, owner_id)
          values (v_rn.lead_id, v_rn.product, v_rn.kind, coalesce(v_lq, v_rn.qty), v_rn.end_date + 1, v_rn.end_date + (v_rn.end_date - v_rn.start_date + 1),
                  -- one-line OBF → its subtotal (as before); more lines → only this product's line, not the other items
                  case when jsonb_array_length(coalesce(o.items, '[]'::jsonb)) > 1 and v_lq is not null and v_lr is not null
                       then round(v_lq * v_lr, 2) else o.subtotal end,
                  v_rn.vendor,
                  left('Renewed via OBF ' || o.obf_no || case when v_lq is not null and v_lq is distinct from v_rn.qty
                       then ' · qty ' || trim(to_char(v_rn.qty, 'FM999999990.##')) || ' → ' || trim(to_char(v_lq, 'FM999999990.##')) else '' end, 1000),
                  'active', coalesce(v_rn.owner_id, o.owner_id))
          returning id into v_ren;
        end if;
        if v_ren is not null then update renewals set status = 'renewed', renewed_to = v_ren where id = q.renewal_id; end if;
      else
        -- AMC: the renewal reminder is set at once
        a := q.amc;
        if a is not null and coalesce(a->>'start', '') ~ '^\d{4}-\d{2}-\d{2}$' then
          insert into renewals(lead_id, product, kind, qty, start_date, end_date, amount, notes, status, owner_id)
          values (o.lead_id, left(coalesce(o.items->0->>'desc', 'AMC'), 200), 'amc', coalesce((o.items->0->>'qty')::numeric, 1),
                  (a->>'start')::date, ((a->>'start')::date + make_interval(months => greatest(1, least(coalesce((a->>'months')::int, 12), 60))))::date - 1,
                  o.subtotal, left('From OBF ' || o.obf_no || ' · ' || coalesce(a->>'coverage', ''), 1000), 'active', o.owner_id);
        else
          a := null;
        end if;
        -- every item that renews (subscriptions, M365, antivirus, firewall licence, domain, AMC…) → its own renewal
        for it in select value from jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) loop
          ri := public.renewable_item(concat_ws(' ', it->>'desc', it->>'details'));
          continue when ri is null or coalesce(btrim(it->>'desc'), '') = '';
          continue when a is not null and ri->>'kind' = 'amc';          -- the AMC card already made it
          v_end := (current_date + make_interval(years => (ri->>'years')::int))::date - 1;
          -- a firewall line is the box + its first-year licence: what renews is the licence, at a different price
          v_prod := left(btrim(it->>'desc') || case when ri->>'fam' = 'Firewall licence' then ' — security licence (UTP)' else '' end, 200);
          -- the same product with the same end date is already tracked → not twice
          continue when exists (select 1 from renewals x where x.lead_id = o.lead_id and x.status = 'active'
                                  and lower(x.product) = lower(v_prod) and abs(x.end_date - v_end) <= 31);
          v_qty := greatest(coalesce(nullif(it->>'qty', '')::numeric, 1), 1);
          v_rate := coalesce(nullif(it->>'rate', '')::numeric, nullif(it->>'price', '')::numeric);
          insert into renewals(lead_id, product, kind, qty, start_date, end_date, amount, vendor, notes, status, owner_id)
          values (o.lead_id, v_prod, ri->>'kind', v_qty, current_date, v_end,
                  case when v_rate is not null and ri->>'fam' <> 'Firewall licence' then round(v_qty * v_rate, 2) end, left(nullif(it->>'vendor', ''), 120),
                  left('Apne aap bana: OBF ' || o.obf_no || ' approve (' || to_char(current_date, 'DD Mon YYYY') || ') · '
                       || (ri->>'years') || ' saal' || coalesce(' · ' || nullif(it->>'details', ''), '')
                       || case when ri->>'fam' = 'Firewall licence' then ' · renewal price (sirf licence) daal dena' else '' end, 1000),
                  'active', o.owner_id);
          v_new := v_new + 1;
          v_names := v_names || case when v_names = '' then '' else ', ' end || left(v_prod, 70) || ' (' || to_char(v_end, 'DD Mon YYYY') || ')';
        end loop;
        if v_new > 0 then
          insert into activities(lead_id, kind, body) values (o.lead_id, 'system', left('🔁 Renewal apne aap set: ' || v_names, 2000));
        end if;
      end if;
    end if;
    v_po := public.vpo_make(o.id);
    perform set_config('crm.sys', 'on', true);
    perform notify(o.owner_id, 'obf', '✅ OBF ' || o.obf_no || ' APPROVE ho gaya — billing shuru karo',
      coalesce(o.customer->>'name', '') || ' · ₹' || to_char(o.grand_total, 'FM99,99,99,999') || ' · Order ' || v_order_no || ' bana'
        || case when v_po > 0 then ' · ' || v_po || ' vendor PO bane' else '' end
        || case when v_new > 0 then ' · ' || v_new || ' renewal set' else '' end || ' · by ' || coalesce(me_name, 'Director')
        || coalesce(' · "' || v_note || '"', ''), '#/obf/' || o.id, o.id);
  else
    update obfs set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = v_note where id = p_id;
    perform notify(o.owner_id, 'obf', '↩️ OBF ' || o.obf_no || ' wapas aaya — badlav chahiye',
      coalesce(o.customer->>'name', '') || ' · ' || v_note || ' · by ' || coalesce(me_name, 'Director'), '#/obf/' || o.id, o.id);
  end if;
  perform set_config('crm.sys', 'off', true);
  return jsonb_build_object('status', case when p_approve then 'approved' else 'rejected' end, 'order_id', v_order, 'order_no', v_order_no,
                            'vendor_pos', v_po, 'renewals', v_new, 'renewal_names', nullif(v_names, ''));
end $function$;
