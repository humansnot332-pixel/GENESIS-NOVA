-- =====================================================================
--  155 · RFQs from TradeIndia, ExportersIndia and JustDial
--   · TradeIndia (user id + profile id + key) and ExportersIndia (email + key):
--     an Admin saves them in Automation; they live in the Vault as one JSON
--     secret per portal; the server pulls new enquiries every 15 minutes.
--   · JustDial (and any portal that pushes): one secret webhook link
--     …/functions/v1/portal-leads?src=<portal>&t=<token>. Only an Admin sees
--     the link; "New link" makes a new token (the old link stops at once).
--   · Nothing secret is readable by Managers / sales — only "saved", the last
--     4 characters of the key and how many RFQs came in the last 7 days.
-- =====================================================================

-- ---------------------------------------------------------------- save / remove a portal (Admin)
create or replace function public.portal_set(p_portal text, p_cfg jsonb) returns boolean
language plpgsql security definer set search_path = public, vault as $$
declare
  nm text; sid uuid; c jsonb := '{}'::jsonb; k text; u text;
begin
  if not public.is_admin() then raise exception 'Sirf Admin key daal sakta hai'; end if;
  if p_portal not in ('tradeindia', 'exportersindia') then raise exception 'Unknown portal'; end if;
  nm := p_portal || '_cfg';
  select id into sid from vault.secrets where name = nm;
  k := nullif(btrim(coalesce(p_cfg->>'key', '')), '');
  if k is null then                       -- empty key = remove the portal
    if sid is not null then delete from vault.secrets where id = sid; end if;
    return false;
  end if;
  if length(k) < 8 or length(k) > 300 or k ~ '\s' then raise exception 'Ye key sahi nahi lagti'; end if;
  c := jsonb_build_object('key', k);
  if p_portal = 'tradeindia' then
    if coalesce(p_cfg->>'userid', '') !~ '^[A-Za-z0-9_.-]{1,40}$' then raise exception 'TradeIndia User ID sahi nahi'; end if;
    if coalesce(p_cfg->>'profile_id', '') !~ '^[A-Za-z0-9_.-]{1,40}$' then raise exception 'TradeIndia Profile ID sahi nahi'; end if;
    c := c || jsonb_build_object('userid', p_cfg->>'userid', 'profile_id', p_cfg->>'profile_id');
  else
    if coalesce(p_cfg->>'email', '') !~* '^[^\s@<>"'',;]+@[^\s@<>"'',;]+\.[a-z]{2,}$' then raise exception 'ExportersIndia ka email sahi nahi'; end if;
    c := c || jsonb_build_object('email', lower(btrim(p_cfg->>'email')));
  end if;
  -- optional API link given by the portal ({key} {userid} {profile_id} {email} {from} {to} get filled in);
  -- only the portal's own https site, so the key can never be sent anywhere else
  u := nullif(btrim(coalesce(p_cfg->>'url', '')), '');
  if u is not null then
    if length(u) > 500 or u ~ '\s'
       or u !~* ('^https://([a-z0-9-]+\.)*' || case p_portal when 'tradeindia' then 'tradeindia' else 'exportersindia' end || '\.com(/|\?|$)')
    then raise exception 'API link portal ki apni https site ka hona chahiye'; end if;
    c := c || jsonb_build_object('url', u);
  end if;
  if sid is null then perform vault.create_secret(c::text, nm, 'Genesis CRM portal RFQs');
  else perform vault.update_secret(sid, c::text); end if;
  return true;
end $$;
revoke all on function public.portal_set(text, jsonb) from public, anon;
grant execute on function public.portal_set(text, jsonb) to authenticated;

-- ---------------------------------------------------------------- the webhook token (Admin: new link)
create or replace function public.portal_hook_rotate() returns text
language plpgsql security definer set search_path = public, vault as $$
declare sid uuid; t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.is_admin() then raise exception 'Sirf Admin link bana sakta hai'; end if;
  select id into sid from vault.secrets where name = 'portal_hook_token';
  if sid is null then perform vault.create_secret(t, 'portal_hook_token', 'Genesis CRM portal webhook');
  else perform vault.update_secret(sid, t); end if;
  return t;
end $$;
revoke all on function public.portal_hook_rotate() from public, anon;
grant execute on function public.portal_hook_rotate() to authenticated;

-- ---------------------------------------------------------------- what the Automation page shows
create or replace function public.portal_status() returns jsonb
language plpgsql security definer set search_path = public, vault as $$
declare r jsonb := '{}'::jsonb; p text; c jsonb; adm boolean := public.is_admin(); tok text;
begin
  if not public.is_manager() then return '{}'::jsonb; end if;
  foreach p in array array['tradeindia', 'exportersindia', 'justdial'] loop
    select decrypted_secret::jsonb into c from vault.decrypted_secrets where name = p || '_cfg' limit 1;
    r := r || jsonb_build_object(p, jsonb_strip_nulls(jsonb_build_object(
      'saved', c is not null,
      'tail', case when c is not null then right(c->>'key', 4) end,
      'userid', case when adm then c->>'userid' end,
      'profile_id', case when adm then c->>'profile_id' end,
      'email', case when adm then c->>'email' end,
      'url', case when adm then c->>'url' end,
      'rfqs_7d', (select count(*) from rfqs where source = p and created_at > now() - interval '7 days'),
      'last_at', (select max(created_at) from rfqs where source = p))));
    c := null;
  end loop;
  if adm then
    select decrypted_secret into tok from vault.decrypted_secrets where name = 'portal_hook_token' limit 1;
    if tok is null then
      tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
      perform vault.create_secret(tok, 'portal_hook_token', 'Genesis CRM portal webhook');
    end if;
    r := r || jsonb_build_object('hook_token', tok);
  end if;
  return r;
end $$;
revoke all on function public.portal_status() from public, anon;
grant execute on function public.portal_status() to authenticated;

-- ---------------------------------------------------------------- the secrets themselves — edge functions (service role) only
create or replace function public.portal_secret(p_name text) returns text
language sql stable security definer set search_path = public, vault as $$
  select decrypted_secret from vault.decrypted_secrets
  where name = p_name and p_name in ('tradeindia_cfg', 'exportersindia_cfg', 'portal_hook_token') limit 1
$$;
revoke all on function public.portal_secret(text) from public, anon, authenticated;
grant execute on function public.portal_secret(text) to service_role;

-- ---------------------------------------------------------------- pull every 15 minutes (only once a portal is saved)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'crm-portals';
    perform cron.schedule('crm-portals', '7,22,37,52 * * * *', $c$
      select net.http_post(
        url     := 'https://broeopflwofwffjoalfh.supabase.co/functions/v1/auto-ingest',
        headers := jsonb_build_object('Content-Type', 'application/json',
                     'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret')),
        body    := '{"only":"portals"}'::jsonb,
        timeout_milliseconds := 60000)
      where exists (select 1 from vault.secrets where name in ('tradeindia_cfg', 'exportersindia_cfg'));
    $c$);
  end if;
end $$;
