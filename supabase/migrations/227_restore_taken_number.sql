-- 227 · Restore works when the number was given out again
-- An approved OBF was deleted and a new OBF made from the same quotation: it got the same, now free, number. Restore then
-- left the old OBF out without a word (its number was taken) and stopped on the vendor PO that points to it:
-- "violates foreign key constraint purchase_orders_obf_id_fkey".
-- Now: · the new OBF is still a draft that was never sent → the old one gets its number back, the draft moves to "19114-2"
--      · the new OBF was already sent / approved → it keeps the number, the old one comes back as "19114-2"
--      · anything else whose phone / number is on a newer record → a plain message, nothing half restored;
--        in a bulk restore only that record (and what hangs on it) stays out, and the answer says how many

create or replace function public.obf_free_no(p_no text) returns text
language plpgsql stable set search_path = public as $$
declare base text := regexp_replace(p_no, '^(.*\d.*)-\d{1,2}$', '\1'); n text; k int := 1;
begin
  n := base;
  while exists (select 1 from obfs where obf_no = n) loop k := k + 1; n := base || '-' || k; end loop;
  return n;
end $$;
revoke all on function public.obf_free_no(text) from public, anon, authenticated;

create or replace function public.apply_reverse(p_src bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r audit_log; cols text; k text; restored int := 0; removed int := 0; reverted int := 0; conflicts int := 0; skipped int := 0; c int; gen boolean;
  o obfs; n text; row_new jsonb; moved jsonb := '[]'; lost text;
begin
  for r in select * from audit_log where txid = p_src and action = 'delete' and table_name = any(undo_tables())
           order by array_position(array['leads','rfqs','quotations','obfs','orders','purchase_orders','invoices','payments','products','renewals','tickets','tasks','message_templates','email_messages','activities','visits'], table_name), id loop
    row_new := r.changes;
    if r.table_name = 'obfs' and row_new->>'obf_no' is not null then
      select * into o from obfs where obf_no = row_new->>'obf_no' and id::text <> r.row_id for update;
      if found then
        n := obf_free_no(o.obf_no);
        if o.status = 'draft' and o.submitted_at is null then update obfs set obf_no = n where id = o.id;
        else row_new := row_new || jsonb_build_object('obf_no', n); end if;
        moved := moved || jsonb_build_object('no', o.obf_no, 'to', n, 'who', case when row_new->>'obf_no' = n then 'old' else 'new' end);
      end if;
    end if;
    select string_agg(quote_ident(a.attname), ',') into cols from pg_attribute a
      where a.attrelid = ('public.' || r.table_name)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    c := 0;
    begin
      execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing', r.table_name, cols, cols, r.table_name) using row_new;
      get diagnostics c = row_count;
    exception when foreign_key_violation then c := 0;   -- what it hangs on did not come back
    end;
    if c > 0 then restored := restored + 1;
    else skipped := skipped + 1; lost := coalesce(lost, undo_label(r.table_name) || ' ' || undo_name(r.changes)); end if;
  end loop;
  if restored = 0 and skipped > 0 then
    raise exception 'Wapas nahi aaya: % — iska phone ya number ab kisi naye record par hai. Pehle naya wala delete ya merge karo', lost;
  end if;
  for r in select * from audit_log where txid = p_src and action = 'update' and table_name = any(undo_tables()) order by id desc loop
    for k in select jsonb_object_keys(r.changes) loop
      select a.attgenerated <> '' into gen from pg_attribute a where a.attrelid = ('public.' || r.table_name)::regclass and a.attname = k and not a.attisdropped;
      if gen is null or gen then continue; end if;
      -- redo of such a restore: the draft keeps its new number while the old OBF still holds the first one
      if r.table_name = 'obfs' and k = 'obf_no' and exists (select 1 from obfs where obf_no = r.changes->k->>0 and id::text <> r.row_id) then continue; end if;
      begin
        execute format('update public.%1$I set %2$I = (jsonb_populate_record(null::public.%1$I, $1)).%2$I where id = $2 and %2$I is not distinct from (jsonb_populate_record(null::public.%1$I, $3)).%2$I',
                       r.table_name, k) using jsonb_build_object(k, r.changes->k->0), r.row_id::bigint, jsonb_build_object(k, r.changes->k->1);
        get diagnostics c = row_count;
      exception when foreign_key_violation then c := 0;   -- the record it pointed to is gone
      end;
      if c > 0 then reverted := reverted + 1; else conflicts := conflicts + 1; end if;
    end loop;
  end loop;
  for r in select * from audit_log where txid = p_src and action = 'insert' and table_name = any(undo_tables()) order by id desc loop
    execute format('delete from public.%I where id = $1', r.table_name) using r.row_id::bigint;
    get diagnostics c = row_count; removed := removed + c;
  end loop;
  return jsonb_build_object('restored', restored, 'reverted', reverted, 'removed', removed, 'conflicts', conflicts, 'skipped', skipped, 'moved', moved);
end $$;
revoke all on function public.apply_reverse(bigint) from public, anon, authenticated;
