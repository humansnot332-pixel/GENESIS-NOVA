-- 202 · An OBF from a revised quotation shows the revision too: PR/26/19106-R1 → OBF 19106-R1
-- (201 dropped the -R1; the owner wants it kept). A normal quotation is unchanged: PR/26/19101 → OBF 19101.
-- If the number is already taken by another OBF it gets -2, -3 … as before (19106-R1-2).

create or replace function public.obf_number_for(p_quote bigint, p_self bigint default null)
returns text language plpgsql stable set search_path = public as $$
declare base text; n text; k int := 1;
begin
  select regexp_replace(upper(substring(quote_no from '(\d+(?:\s*-\s*[Rr]\d+)?)\s*$')), '\s', '', 'g') into base from quotations where id = p_quote;
  if base is null then return null; end if;
  n := base;
  while exists (select 1 from obfs where obf_no = n and id is distinct from p_self) loop
    k := k + 1; n := base || '-' || k;
  end loop;
  return n;
end $$;

-- data fix: OBFs of revised quotations that lost the -R tag
do $$
declare r record; v_new text; pat text;
begin
  perform set_config('crm.sys', 'on', true);
  for r in select o.id, o.obf_no, o.quotation_id, o.lead_id, o.created_at from obfs o join quotations q on q.id = o.quotation_id
            where q.quote_no ~* '-\s*R\d+\s*$' and o.obf_no !~* '-R\d+' loop
    v_new := public.obf_number_for(r.quotation_id, r.id);
    if v_new is null or v_new = r.obf_no then continue; end if;
    pat := 'OBF ' || r.obf_no || '(?![\w-])';
    update obfs set obf_no = v_new where id = r.id;
    update purchase_orders set notes = regexp_replace(notes, pat, 'OBF ' || v_new, 'g') where obf_id = r.id;
    update notifications set title = regexp_replace(title, pat, 'OBF ' || v_new, 'g'), body = regexp_replace(body, pat, 'OBF ' || v_new, 'g')
     where kind in ('obf', 'vpo') and coalesce(title, '') || coalesce(body, '') ~ pat and created_at >= r.created_at;
    update activities set body = regexp_replace(body, pat, 'OBF ' || v_new, 'g')
     where lead_id = r.lead_id and body ~ pat and created_at >= r.created_at;
  end loop;
  perform set_config('crm.sys', 'off', true);
end $$;
