-- 159 · PC backup (v222): an office PC copies the nightly data backups + every uploaded file
-- (mail / ticket / lead files, HR documents, brand images — not Team Chat files, they stay private) once an hour, so a copy lives OUTSIDE Supabase.
-- Same idea as the Tally connector: Admin makes a key in Company → Backup, the key sits only inside
-- the downloaded GenesisNovaBackup.ps1, the server keeps just its sha256. The edge function `pc-backup`
-- (service role) checks the key with pcb_auth() and hands out 1-hour signed download links.

create table if not exists public.pc_backup (
  id smallint primary key default 1 check (id = 1),
  key_hash text, key_hint text,
  created_by uuid, created_at timestamptz,
  last_seen timestamptz,            -- every run (hourly)
  last_ok timestamptz,              -- last run that finished without an error
  last_pc text,
  files int not null default 0,     -- files on the PC after the last run
  bytes bigint not null default 0,
  got int not null default 0,       -- downloaded in the last run
  last_error text,
  warned_at timestamptz
);
alter table public.pc_backup enable row level security;
revoke all on public.pc_backup from public, anon, authenticated;
grant all on public.pc_backup to service_role;

-- Admin: new key (the old PC file stops at once). Shown once, never stored in plain text.
create or replace function public.pcb_new_key() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare k text;
begin
  if not public.is_admin() then raise exception 'Sirf Admin'; end if;
  k := 'gxb_' || encode(gen_random_bytes(24), 'hex');
  insert into pc_backup(id, key_hash, key_hint, created_by, created_at, last_seen, last_ok, last_pc, files, bytes, got, last_error, warned_at)
  values (1, encode(digest(k, 'sha256'), 'hex'), right(k, 4), auth.uid(), now(), null, null, null, 0, 0, 0, null, null)
  on conflict (id) do update set key_hash = excluded.key_hash, key_hint = excluded.key_hint, created_by = excluded.created_by,
    created_at = excluded.created_at, last_seen = null, last_ok = null, last_pc = null, files = 0, bytes = 0, got = 0, last_error = null, warned_at = null;
  return k;
end $$;

-- Admin: switch the PC backup off (the PC file stops working)
create or replace function public.pcb_off() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sirf Admin'; end if;
  delete from pc_backup where id = 1;
end $$;

-- Admin: status for the Company → Backup card
create or replace function public.pcb_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r pc_backup;
begin
  if not public.is_admin() then raise exception 'Sirf Admin'; end if;
  select * into r from pc_backup where id = 1;
  if r.key_hash is null then return jsonb_build_object('set_up', false); end if;
  return jsonb_build_object('set_up', true, 'hint', r.key_hint, 'created_at', r.created_at,
    'created_by', (select full_name from profiles where id = r.created_by),
    'last_seen', r.last_seen, 'last_ok', r.last_ok, 'pc', r.last_pc, 'files', r.files, 'bytes', r.bytes, 'got', r.got,
    'error', r.last_error,
    'server_files', (select count(*) from storage.objects where bucket_id in ('backups', 'brand', 'crm-files', 'hr-docs') and not (bucket_id = 'crm-files' and name like 'chat/%')),
    'server_bytes', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects where bucket_id in ('backups', 'brand', 'crm-files', 'hr-docs') and not (bucket_id = 'crm-files' and name like 'chat/%')));
end $$;

-- edge function only: is this the PC's key? (also stamps last_seen)
create or replace function public.pcb_auth(p_key text, p_pc text default null) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare h text := (select key_hash from pc_backup where id = 1);
begin
  if h is null or p_key is null or encode(digest(p_key, 'sha256'), 'hex') <> h then return false; end if;
  update pc_backup set last_seen = now(), last_pc = coalesce(left(nullif(btrim(p_pc), ''), 80), last_pc) where id = 1;
  return true;
end $$;

-- edge function only: every stored file, oldest change first, in pages (cursor = updated_at + bucket/name)
create or replace function public.pcb_objects(p_since timestamptz default null, p_after text default null, p_limit int default 500)
returns table(bucket text, name text, size bigint, updated timestamptz)
language sql stable security definer set search_path = public, storage as $$
  select o.bucket_id::text, o.name::text, coalesce((o.metadata->>'size')::bigint, 0), coalesce(o.updated_at, o.created_at)
    from storage.objects o
   where o.bucket_id in ('backups', 'brand', 'crm-files', 'hr-docs')
     and o.name is not null and right(o.name, 1) <> '/'
     and not (o.bucket_id = 'crm-files' and o.name like 'chat/%')      -- team chat stays private (like the nightly backup)
     and (p_since is null
          or coalesce(o.updated_at, o.created_at) > p_since
          or (coalesce(o.updated_at, o.created_at) = p_since and o.bucket_id || '/' || o.name > coalesce(p_after, '')))
   order by coalesce(o.updated_at, o.created_at), o.bucket_id || '/' || o.name
   limit least(greatest(coalesce(p_limit, 500), 1), 1000)
$$;

-- edge function only: what the PC reported at the end of a run
create or replace function public.pcb_report(p_files int, p_bytes bigint, p_got int, p_error text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  update pc_backup set files = greatest(coalesce(p_files, 0), 0), bytes = greatest(coalesce(p_bytes, 0), 0), got = greatest(coalesce(p_got, 0), 0),
    last_error = left(nullif(btrim(p_error), ''), 500),
    last_ok = case when nullif(btrim(p_error), '') is null then now() else last_ok end,
    warned_at = case when nullif(btrim(p_error), '') is null then null else warned_at end
  where id = 1;
end $$;

revoke all on function public.pcb_new_key(), public.pcb_off(), public.pcb_status() from public, anon;
grant execute on function public.pcb_new_key(), public.pcb_off(), public.pcb_status() to authenticated, service_role;
revoke all on function public.pcb_auth(text, text), public.pcb_objects(timestamptz, text, int), public.pcb_report(int, bigint, int, text) from public, anon, authenticated;
grant execute on function public.pcb_auth(text, text), public.pcb_objects(timestamptz, text, int), public.pcb_report(int, bigint, int, text) to service_role;

-- the key hash stays out of the nightly backup (like push keys)
create or replace function public.backup_tables() returns table(name text, pk text[])
language sql stable security definer set search_path = public as $$
  select c.relname::text,
         coalesce((select array_agg(a.attname::text order by array_position(i.indkey::int2[], a.attnum))
                     from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
                    where i.indrelid = c.oid and i.indisprimary), '{}')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p')
     and c.relname not in ('push_subs', 'undo_state', 'pc_backup')      -- phone push keys / undo state / PC backup key
     and c.relname not like 'chat\_%' and c.relname <> 'chats'   -- team chat is private to its members
   order by c.relname
$$;
revoke all on function public.backup_tables() from public, anon, authenticated;
grant execute on function public.backup_tables() to service_role;

-- nightly check (22:15 UTC): also tell Admins when the PC copy is 2+ days old (once a day)
create or replace function public.backup_watch()
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare last timestamptz; pc pc_backup; res text := 'ok';
begin
  select * into pc from pc_backup where id = 1;
  if pc.key_hash is not null and coalesce(pc.last_ok, pc.created_at) < now() - interval '48 hours'
     and (pc.warned_at is null or pc.warned_at < now() - interval '20 hours') then
    insert into notifications(user_id, kind, title, body, link)
    select p.id, 'backup', '⚠️ PC backup 2 din se nahi chala',
           'Aakhri PC backup: ' || coalesce(to_char(pc.last_ok at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'kabhi nahi')
           || coalesce(' (' || pc.last_pc || ')', '') || '. Backup wala PC on karo — Company → Backup mein status dekho.',
           '#/company'
      from profiles p where p.active and p.role = 'admin';
    update pc_backup set warned_at = now() where id = 1;
    res := 'pc-warned';
  end if;

  select max(created_at) into last from storage.objects where bucket_id = 'backups' and name like '%.json.gz';
  if last is not null and last > now() - interval '20 hours' then return res; end if;
  perform net.http_post(
    url     := 'https://broeopflwofwffjoalfh.supabase.co/functions/v1/backup',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 150000);
  insert into notifications(user_id, kind, title, body, link)
  select p.id, 'backup', '⚠️ Raat ka backup nahi bana',
         'Aakhri backup: ' || coalesce(to_char(last at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'kabhi nahi')
         || '. Dobara try ho raha hai — Company settings → Backups mein check karo, ya "Abhi backup lo" dabao.',
         '#/company'
    from profiles p where p.active and p.role = 'admin';
  return 'retried';
end $function$;
revoke all on function public.backup_watch() from public, anon, authenticated;
grant execute on function public.backup_watch() to service_role;
