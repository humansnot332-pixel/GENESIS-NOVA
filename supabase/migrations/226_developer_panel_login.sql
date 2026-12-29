-- =====================================================================
--  226 · Developer Panel on its own website (Cloudflare), with a login
--   · dev_do     every action of the page behind one name — for the owner's connector only (postgres)
--   · dev_panel  the same, for the website: a CRM login, and it must be ops_dev.owner_id's. Any other login,
--                another Admin too, is refused here in the database, whatever the page shows.
--   A login ended from the CRM ("Bahar karo", migration 110) is refused as well.
-- =====================================================================
create or replace function public.dev_is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ops_dev d join profiles p on p.id = d.owner_id where d.id = 1 and d.owner_id = auth.uid() and p.active and p.role = 'admin') and public.session_ok()
$$;

create or replace function public.dev_do(p_do text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint; r text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 20000 then return '{"error":"Too much or wrong data"}'; end if;
  if p_do = 'load' then return jsonb_build_object('dev', dev_snapshot(), 'crm', ops_snapshot()); end if;
  if p_do = 'app_save' then return dev_app_save(p); end if;
  if p_do = 'settings_save' then return to_jsonb(dev_settings_save(p)); end if;
  if coalesce(p->>'id', '') !~ '^\d{1,15}$' then return '{"error":"Unknown action"}'; end if;
  v_id := (p->>'id')::bigint;
  case p_do
    when 'app_delete' then r := dev_app_delete(v_id);
    when 'key_new'    then r := coalesce(dev_key_new(v_id), 'not found');
    when 'issue_set'  then r := dev_issue_set(v_id, coalesce(p->>'status', ''));
    when 'crm_issue'  then r := ops_set(v_id, coalesce(p->>'status', ''));
    when 'bill_pay'   then r := dev_bill_pay(v_id, nullif(p->>'amount', '')::numeric, p->>'mode', p->>'ref', nullif(p->>'on', '')::date);
    when 'bill_unpay' then r := dev_bill_unpay(v_id);
    when 'bill_mark'  then r := dev_bill_mark(v_id, coalesce(p->>'what', ''), p->>'note');
    else return '{"error":"Unknown action"}';
  end case;
  return to_jsonb(r);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then return '{"error":"Check the values"}';
end $$;

create or replace function public.dev_panel(p_do text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not dev_is_owner() then raise exception 'not_owner' using errcode = '42501'; end if;
  return dev_do(p_do, p);
end $$;

revoke all on function public.dev_is_owner() from public, anon, authenticated;
revoke all on function public.dev_do(text, jsonb) from public, anon, authenticated;
revoke all on function public.dev_panel(text, jsonb) from public, anon;
grant execute on function public.dev_panel(text, jsonb) to authenticated;
