-- v276 · fast smart search on quotations: one stored text with everything a person may type
-- (number, customer, contact, email, phone, GSTIN, ref, items) + a trigram index.
-- The list's search ANDs each typed word against it ("smart plan m365" in any order).
alter table public.quotations add column if not exists search_text text generated always as (
  coalesce(quote_no, '') || ' ' || coalesce(to_party->>'name', '') || ' ' || coalesce(to_party->>'contact', '') || ' ' ||
  coalesce(to_party->>'email', '') || ' ' || coalesce(to_party->>'phone', '') || ' ' || coalesce(to_party->>'gstin', '') || ' ' ||
  coalesce(ref, '') || ' ' || coalesce(items_text, '')) stored;
create index if not exists quotations_search_trgm on public.quotations using gin (search_text gin_trgm_ops);

-- the audit trail skips it (it only repeats other columns)
create or replace function public.audit() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare d jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_array(o.value, n.value)) into d
    from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
    where n.value is distinct from o.value and n.key not in
      ('updated_at','last_seen','score','score_note','email_count','reply_count','last_reply_at','last_emailed_at',
       'call_count','last_contacted','view_count','last_viewed_at','first_viewed_at','mail_last_sync','phone_norm','mail_send_at','mail_script_v','mail_sig_ver','mail_sig_err','open_count','click_count','opened_at','last_open_at','open_via','receipt_at','open_notified_at','first_hit_at','search_text');
    if d is null then return new; end if;
  elsif tg_op = 'INSERT' then d := null;
  else d := to_jsonb(old) - 'search_text';
  end if;
  insert into public.audit_log(actor, action, table_name, row_id, changes, txid, undo_of)
  values (auth.uid(), lower(tg_op), tg_table_name, coalesce(to_jsonb(new)->>'id', to_jsonb(old)->>'id'), d,
          txid_current(), nullif(current_setting('crm.undo_of', true), '')::bigint);
  return coalesce(new, old);
end $function$;
