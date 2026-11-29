-- =====================================================================
--  111 · Phone notifications for everything in the bell + signed-out devices stop getting them
--   • push_on_notify: every bell notification of a person goes to their phones (was: only
--     tickets given to them + the morning digest)
--   • push_subs.device_key: which browser / app the phone subscription belongs to (the same key the
--     login record keeps) → "Bahar karo" on a device also stops that device's notifications
-- =====================================================================
alter table public.push_subs add column if not exists device_key text;

create or replace function public.push_link(p_endpoint text, p_key text) returns void
language sql security definer set search_path = public as $$
  update push_subs set device_key = left(nullif(btrim(p_key), ''), 64)
   where endpoint = p_endpoint and user_id = auth.uid() and public.is_active()
$$;
revoke all on function public.push_link(text, text) from public, anon;
grant execute on function public.push_link(text, text) to authenticated;

create or replace function public.push_on_notify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from push_subs s where s.user_id = new.user_id)
     and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    perform net.http_post(
      url := coalesce((select value->>'fn_url' from settings where key = 'push'), 'https://broeopflwofwffjoalfh.supabase.co/functions/v1/push-send'),
      body := jsonb_build_object('action', 'send', 'id', new.id),
      params := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret' limit 1)),
      timeout_milliseconds := 15000);
  end if;
  return new;
end $$;
revoke execute on function public.push_on_notify() from public, anon, authenticated;

-- signing a device out also removes that device's phone notifications
create or replace function public.end_session(p_session uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare owner uuid; dk text;
begin
  select user_id, device_key into owner, dk from login_log where session_id = p_session;
  if owner is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if owner <> auth.uid() and not public.is_admin() then raise exception 'Permission denied'; end if;
  delete from auth.sessions where id = p_session;
  update login_log set ended_at = now() where session_id = p_session and ended_at is null;
  if dk is not null then delete from push_subs where user_id = owner and device_key = dk; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.end_session(uuid) from public, anon;
grant execute on function public.end_session(uuid) to authenticated;
