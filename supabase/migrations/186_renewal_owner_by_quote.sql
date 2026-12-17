-- A renewal belongs to whoever made that customer's quotation for the product (Admin's call, 17 Dec):
-- the latest quotation of the same company with the same product family first, else its latest quotation.
-- ERP quotations count through their maker's name ("Banayi: …" → the CRM user with that name).
-- Used by the renewal Excel upload (new rows) and once for the old ones (owner empty / the uploader).
create or replace function public.renewal_owner_by_quote(p_ids bigint[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is not null and not (select public.sees_all()) then raise exception 'Permission denied'; end if;
  with r as (
    select r.id, r.lead_id,
      case
        when r.product ~* 'microsoft|365|office' then '365|office|microsoft|m365'
        when r.product ~* 'tally' then 'tally'
        when r.product ~* 'autocad|aec|revit|forma|autodesk' then 'autocad|aec|revit|forma|autodesk|bim'
        when r.product ~* '^amc' then 'amc|maintenance'
        when r.product ~* 'antivirus|quick ?heal|seqrite|eps' then 'antivirus|quick ?heal|seqrite|eps|total security'
        when r.product ~* 'adobe' then 'adobe|acrobat|creative'
        when r.product ~* 'host|web space|domain' then 'host|web space|domain'
        else regexp_replace(lower(split_part(r.product, ' ', 1)), '[^a-z0-9]', '', 'g') end kw
    from renewals r where r.id = any(p_ids) and r.status in ('active', 'unconfirmed')
  ), pick as (
    select r.id, (
      select coalesce(q.owner_id, (select p.id from profiles p where public.name_key(p.full_name) = q.erp_by and coalesce(p.active, true) limit 1))
        from quotations q
       where q.lead_id = r.lead_id
         and coalesce(q.owner_id, (select p.id from profiles p where public.name_key(p.full_name) = q.erp_by and coalesce(p.active, true) limit 1)) is not null
       order by (r.kw <> '' and q.items_text ~* r.kw) desc, q.quote_date desc nulls last, q.id desc limit 1) who
    from r
  )
  update renewals t set owner_id = p.who from pick p where t.id = p.id and p.who is not null and t.owner_id is distinct from p.who;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.renewal_owner_by_quote(bigint[]) from public, anon;
grant execute on function public.renewal_owner_by_quote(bigint[]) to authenticated;
