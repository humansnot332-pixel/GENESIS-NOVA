-- 201 · An OBF made from a revised quotation keeps the quotation's number.
-- Bug: the OBF number was "the digits at the end of the quote number". For a revision
-- (PR/26/19106-R1) that is the "1" of "-R1", so the OBF became "OBF 1".
-- Now the revision tag (-R1, -R2 …) is dropped first: PR/26/19106-R1 → OBF 19106
-- (if 19106 is already taken by another OBF it becomes 19106-2, as before).

create or replace function public.obf_number_for(p_quote bigint, p_self bigint default null)
returns text language plpgsql stable set search_path = public as $$
declare base text; n text; k int := 1;
begin
  select substring(regexp_replace(quote_no, '\s*-\s*R\d+\s*$', '', 'i') from '(\d+)\s*$') into base from quotations where id = p_quote;
  if base is null then return null; end if;
  n := base;
  while exists (select 1 from obfs where obf_no = n and id is distinct from p_self) loop
    k := k + 1; n := base || '-' || k;
  end loop;
  return n;
end $$;

-- data fix: OBFs that already got the revision digit as their number
do $$
declare r record; v_new text;
begin
  perform set_config('crm.sys', 'on', true);
  for r in select o.id, o.obf_no, o.quotation_id from obfs o join quotations q on q.id = o.quotation_id
            where q.quote_no ~* '-\s*R\d+\s*$' and o.obf_no = substring(q.quote_no from '(\d+)\s*$') loop
    v_new := public.obf_number_for(r.quotation_id, r.id);
    if v_new is null or v_new = r.obf_no then continue; end if;
    update obfs set obf_no = v_new where id = r.id;
    update purchase_orders set notes = regexp_replace(notes, 'OBF ' || r.obf_no || '\M', 'OBF ' || v_new) where obf_id = r.id;
    update notifications set title = regexp_replace(title, 'OBF ' || r.obf_no || '\M', 'OBF ' || v_new),
                             body = regexp_replace(body, 'OBF ' || r.obf_no || '\M', 'OBF ' || v_new)
     where kind in ('obf', 'vpo') and coalesce(title, '') || coalesce(body, '') ~ ('OBF ' || r.obf_no || '\M')
       and created_at >= (select created_at from obfs where id = r.id);
    update activities set body = regexp_replace(body, 'OBF ' || r.obf_no || '\M', 'OBF ' || v_new)
     where lead_id = (select lead_id from obfs where id = r.id) and body ~ ('OBF ' || r.obf_no || '\M')
       and created_at >= (select created_at from obfs where id = r.id);
  end loop;
  perform set_config('crm.sys', 'off', true);
end $$;
