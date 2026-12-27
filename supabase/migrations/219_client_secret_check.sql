-- Outlook client secret: a wrong value can no longer replace the working one (Watchtower #13)
CREATE OR REPLACE FUNCTION public.set_integration_key(p_name text, p_value text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault'
AS $function$
declare sid uuid; v text := nullif(btrim(coalesce(p_value, '')), '');
begin
  if not public.is_admin() then raise exception 'Sirf Admin key daal sakta hai'; end if;
  if p_name is null or p_name not in ('indiamart_crm_key', 'ms_client_secret') then raise exception 'Unknown key'; end if;
  if v is not null and (length(v) < 10 or length(v) > 300 or v ~ '\s') then raise exception 'Ye key sahi nahi lagti'; end if;
  -- a Microsoft client secret is about 40 characters; anything short, or the Secret ID (a GUID), is a slip and must not replace the working one
  if p_name = 'ms_client_secret' and v is not null and (length(v) < 30 or v ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') then
    raise exception 'Ye client secret nahi hai (Value lagbhag 40 characters ki hoti hai), purana secret waise hi rakha hai';
  end if;
  select id into sid from vault.secrets where name = p_name;
  if v is null then
    if sid is not null then delete from vault.secrets where id = sid; end if;
    return false;
  end if;
  if sid is null then perform vault.create_secret(v, p_name, 'Genesis CRM integration key');
  else perform vault.update_secret(sid, v); end if;
  return true;
end $function$;
