-- =====================================================================
--  117 · "Bahar karo" (sign a device out) always stops that phone's notifications
--   Phones that turned notifications on before v119 have no device_key on their push row, so
--   end_session() couldn't tell which row was theirs and the phone kept getting notifications.
--   Now: signing a device out also removes the person's push rows that have no device_key
--   (a phone that is still in use re-registers itself — with its key — the next time the app opens),
--   and those unlinked rows are removed once now.
-- =====================================================================
create or replace function public.end_session(p_session uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare owner uuid; dk text;
begin
  select user_id, device_key into owner, dk from login_log where session_id = p_session;
  if owner is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if owner <> auth.uid() and not public.is_admin() then raise exception 'Permission denied'; end if;
  delete from auth.sessions where id = p_session;
  update login_log set ended_at = now() where session_id = p_session and ended_at is null;
  delete from push_subs where user_id = owner and (device_key is null or device_key = dk);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.end_session(uuid) from public, anon;
grant execute on function public.end_session(uuid) to authenticated;

-- once: push rows that were never tied to a device
delete from public.push_subs where device_key is null;
