-- =====================================================================
--  233 · Developer Panel: Disable / Enable for every app
--   Disable: the app shows one message over the whole screen until it is enabled again. Nothing is deleted, no data is touched.
--   · other apps: every answer to pulse.js (version 2 and later) carries "off"; an open app asks every 10 minutes
--   · this CRM:   settings.app_off = { on, msg, at, by }; appoff.js shows the message to everyone but the panel's owner
--   It is a closed door, not a wall: the app's own database keeps answering whoever talks to it directly.
-- =====================================================================
alter table public.ops_apps add column if not exists off_at timestamptz, add column if not exists off_msg text,
  add column if not exists pulse_v int;                 -- which pulse.js the app carries (1 = cannot be disabled)

create or replace function public.dev_app_power(p_id bigint, p_on boolean, p_msg text default null) returns text
language plpgsql security definer set search_path to 'public' as $function$
declare a ops_apps; m text := coalesce(nullif(left(btrim(coalesce(p_msg, '')), 300), ''), 'This app is closed for a short time. Please try again later.');
begin
  select * into a from ops_apps where id = p_id for update;
  if not found then return 'App not found'; end if;
  if not p_on and not a.is_crm and coalesce(a.pulse_v, 0) < 2 then return 'This app does not have the new pulse.js yet, so it cannot be disabled from here'; end if;
  update ops_apps set off_at = case when p_on then null else coalesce(off_at, now()) end, off_msg = case when p_on then null else m end where id = p_id;
  if a.is_crm then
    insert into settings(key, value) values ('app_off', case when p_on then '{"on":false}'::jsonb
      else jsonb_build_object('on', true, 'msg', m, 'at', now(), 'by', (select owner_id from ops_dev where id = 1)) end)
    on conflict (key) do update set value = excluded.value;
  end if;
  return 'ok';
end $function$;
revoke all on function public.dev_app_power(bigint, boolean, text) from public, anon, authenticated;

-- a disabled app must stay reachable, or nobody could enable it again
create or replace function public.dev_app_delete(p_id bigint) returns text language plpgsql security definer set search_path to 'public' as $function$
begin
  if exists (select 1 from ops_apps where id = p_id and is_crm) then return 'The CRM cannot be removed'; end if;
  if exists (select 1 from ops_apps where id = p_id and off_at is not null) then return 'This app is disabled. Enable it first, then remove it.'; end if;
  if exists (select 1 from ops_app_bills where app_id = p_id and paid > 0) then return 'This app has payments. Set its status to Ended instead, so the record stays.'; end if;
  delete from ops_app_bills where app_id = p_id; delete from ops_apps where id = p_id;
  return case when found then 'ok' else 'not found' end;
end $function$;
create or replace function public.dev_key_new(p_id bigint) returns text language plpgsql security definer set search_path to 'public' as $function$
begin
  if exists (select 1 from ops_apps where id = p_id and off_at is not null) then return 'This app is disabled. Enable it first: a new key cuts the link to it.'; end if;
  update ops_apps set key = 'dp_' || replace(gen_random_uuid()::text, '-', '') where id = p_id;
  return case when found then 'ok' end;
end $function$;

CREATE OR REPLACE FUNCTION public.dev_ingest(p_key text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a ops_apps; e jsonb; k text; m text; pl text; inc int; v_day date := dev_today(); v_hr timestamptz := date_trunc('hour', now()); used int; b ops_app_bills; bz text;
  sid text := nullif(left(regexp_replace(coalesce(p->>'s', ''), '[^A-Za-z0-9]', '', 'g'), 24), ''); ver text := nullif(left(regexp_replace(coalesce(p->>'v', ''), '[^A-Za-z0-9._ -]', '', 'g'), 40), '');
  ua text := nullif(left(coalesce(p->>'ua', ''), 200), ''); off jsonb := '{}'; c_err int := 0; c_bug int := 0; c_gl int := 0; c_slow int := 0; opened int := case when p->>'o' = '1' then 1 else 0 end;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return '{"ok":false}'; end if;
  select * into a from ops_apps where key = p_key and not is_crm;
  if not found then return '{"ok":false}'; end if;
  if a.off_at is not null then off := jsonb_build_object('off', jsonb_build_object('m', a.off_msg)); end if;      -- goes with every answer
  if a.status = 'ended' then return '{"ok":false}'::jsonb || off; end if;
  if p->>'c' = '1' then return '{"ok":true}'::jsonb || off; end if;                                                -- only asking "am I on?": nothing is written
  insert into ops_app_hours(app_id, hr, n) values (a.id, v_hr, 1) on conflict (app_id, hr) do update set n = ops_app_hours.n + 1 returning n into used;
  if used > 1200 then return '{"ok":false,"wait":true}'::jsonb || off; end if;

  for e in select x from jsonb_array_elements(case when jsonb_typeof(p->'e') = 'array' then p->'e' else '[]'::jsonb end) with ordinality q(x, i) where i <= 20 and jsonb_typeof(x) = 'object' loop
    k := e->>'t'; m := btrim(dev_clean(e->>'m', 300)); pl := nullif(btrim(dev_clean(e->>'p', 100)), '');
    continue when k is null or k not in ('error', 'bug', 'glitch', 'slow') or m = '';
    inc := case when coalesce(e->>'n', '') ~ '^\d{1,3}$' then least(greatest((e->>'n')::int, 1), 100) else 1 end;
    perform dev_note(a.id, md5(k || '|' || case when k = 'slow' then coalesce(pl, '') else regexp_replace(lower(left(m, 160)), '\d+', '#', 'g') end), k,
      case when e->>'f' = '1' then 'high' when k in ('error', 'bug') then 'med' else 'low' end, m, nullif(dev_clean(e->>'d', 3000), ''), pl, ver, ua, sid, inc);
    case k when 'error' then c_err := c_err + inc; when 'bug' then c_bug := c_bug + inc; when 'glitch' then c_gl := c_gl + inc; else c_slow := c_slow + inc; end case;
  end loop;

  insert into ops_app_days(app_id, day, opens, errors, bugs, glitches, slow) values (a.id, v_day, opened, c_err, c_bug, c_gl, c_slow)
  on conflict (app_id, day) do update set opens = ops_app_days.opens + excluded.opens, errors = ops_app_days.errors + excluded.errors, bugs = ops_app_days.bugs + excluded.bugs,
    glitches = ops_app_days.glitches + excluded.glitches, slow = ops_app_days.slow + excluded.slow;
  if c_err + c_bug > 0 then update ops_app_hours set state = greatest(state, 1) where app_id = a.id and hr = v_hr; end if;
  if sid is not null and (select count(*) from ops_app_seen where app_id = a.id and day = v_day) < 5000 then
    insert into ops_app_seen(app_id, day, sid) values (a.id, v_day, sid) on conflict do nothing;
  end if;
  update ops_apps set last_seen = now(), version = coalesce(ver, version),
    pulse_v = case when opened = 1 then greatest(coalesce(pulse_v, 1), case when p->>'pv' ~ '^\d{1,3}$' then (p->>'pv')::int else 1 end) else pulse_v end where id = a.id;

  if a.off_at is not null then return '{"ok":true}'::jsonb || off; end if;
  if a.notice_on and opened = 1 then
    select * into b from ops_app_bills where app_id = a.id and status = 'open' and due <= v_day + 3 order by due limit 1;
    if found then
      select biz_name into bz from ops_dev where id = 1;
      return jsonb_build_object('ok', true, 'notice', case when b.due < v_day then 'Subscription renewal was due on ' else 'Subscription renewal is due on ' end || to_char(b.due, 'FMDD Mon YYYY')
        || '. Please contact ' || coalesce(nullif(bz, ''), 'your software provider') || '.');
    end if;
  end if;
  return '{"ok":true}';
end $function$;

CREATE OR REPLACE FUNCTION public.dev_do(p_do text, p jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id bigint; r text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or length(p::text) > 20000 then return '{"error":"Too much or wrong data"}'; end if;
  if p_do = 'load' then return jsonb_build_object('dev', dev_snapshot(), 'crm', ops_snapshot()); end if;
  if p_do = 'app_save' then return dev_app_save(p); end if;
  if p_do = 'settings_save' then return to_jsonb(dev_settings_save(p)); end if;
  if coalesce(p->>'id', '') !~ '^\d{1,15}$' then return '{"error":"Unknown action"}'; end if;
  v_id := (p->>'id')::bigint;
  case p_do
    when 'app_power'  then r := dev_app_power(v_id, coalesce((p->>'on')::boolean, true), p->>'msg');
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
end $function$;
