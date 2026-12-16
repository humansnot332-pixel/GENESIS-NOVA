-- 175 · Autodesk sync (Partner WebServices → ExportSubscriptions)
--   adsk-sync (edge function) asks Autodesk for a subscriptions export, unlocks the file and keeps
--   the rows here. Nothing here touches Renewals: an Admin / Manager opens Automation → Autodesk →
--   "Preview → Renewals", sees what would change (the same screen as Renewals → Update from Excel)
--   and only "Import" writes, with Undo.
--   Keys stay in Supabase secrets (ADSK_STG_* / ADSK_LIVE_*); environment + CSNs in settings 'autodesk'.

-- the subscriptions as Autodesk last sent them (one row per subscription and environment)
create table if not exists public.adsk_subs (
  env          text not null check (env in ('stg', 'live')),
  sub_id       text not null,
  ref_no       text,
  partner_csn  text,
  cust_csn     text,
  company      text,
  city         text,
  product      text,
  offering     text,
  qty          numeric,
  start_date   date,
  end_date     date,
  end_raw      text,
  status       text,
  auto_renew   text,
  term         text,
  admin_name   text,
  admin_email  text,
  run_id       bigint,
  seen_at      timestamptz not null default now(),
  primary key (env, sub_id)
);
create index if not exists adsk_subs_seen on public.adsk_subs (env, seen_at desc);
alter table public.adsk_subs enable row level security;
revoke all on public.adsk_subs from anon, authenticated;
grant select on public.adsk_subs to authenticated;
drop policy if exists adsk_subs_read on public.adsk_subs;
create policy adsk_subs_read on public.adsk_subs for select to authenticated using ((select public.is_manager()));

-- one row per export asked from Autodesk (the file password lives here until the file is read, then it is wiped)
create table if not exists public.adsk_runs (
  id          bigserial primary key,
  env         text not null,
  csn         text,
  kind        text not null default 'subscriptions',
  export_id   text,
  pw          text,
  status      text not null default 'processing' check (status in ('processing', 'done', 'error')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  rows        int,
  error       text,
  who         text
);
create index if not exists adsk_runs_env on public.adsk_runs (env, id desc);
alter table public.adsk_runs enable row level security;
revoke all on public.adsk_runs from anon, authenticated;

-- what the Autodesk card shows (no passwords, no customer rows)
create or replace function public.adsk_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_env text := coalesce((select value ->> 'env' from settings where key = 'autodesk'), 'stg');
begin
  if not (select public.is_manager()) then return null; end if;
  return jsonb_build_object(
    'env', v_env,
    'runs', (select coalesce(jsonb_agg(to_jsonb(r) order by r.id desc), '[]') from
              (select id, csn, status, started_at, finished_at, rows, left(error, 300) error, who from adsk_runs where env = v_env order by id desc limit 6) r),
    'subs', (select count(*) from adsk_subs where env = v_env),
    'active', (select count(*) from adsk_subs where env = v_env and status ~* '^active'),
    'last_seen', (select max(seen_at) from adsk_subs where env = v_env));
end $$;
revoke all on function public.adsk_status() from public, anon;
grant execute on function public.adsk_status() to authenticated;

-- private: never in the backup files (Autodesk can always send them again; the run table holds file passwords)
create or replace function public.backup_tables()
 returns table(name text, pk text[])
 language sql stable security definer set search_path to 'public'
as $function$
  select c.relname::text,
         coalesce((select array_agg(a.attname::text order by array_position(i.indkey::int2[], a.attnum))
                     from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
                    where i.indrelid = c.oid and i.indisprimary), '{}')
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p')
     and c.relname not in ('push_subs', 'undo_state', 'pc_backup')      -- phone push keys / undo state / PC backup key
     and c.relname not like 'chat\_%' and c.relname <> 'chats'   -- team chat is private to its members
     and c.relname not like 'ops\_%'                              -- Watchtower (health monitor) — owner only
     and c.relname not like 'adsk\_%'                             -- Autodesk sync copy + file passwords
   order by c.relname
$function$;

-- every 15 min: finish an export that is ready, or ask for a new one once a day
do $$
begin
  perform cron.unschedule('crm-autodesk') where exists (select 1 from cron.job where jobname = 'crm-autodesk');
  perform cron.schedule('crm-autodesk', '4,19,34,49 * * * *', $c$
    select net.http_post(
      url     := 'https://broeopflwofwffjoalfh.supabase.co/functions/v1/adsk-sync',
      headers := jsonb_build_object('Content-Type', 'application/json',
                   'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'crm_cron_secret')),
      body    := '{}'::jsonb,
      timeout_milliseconds := 120000);
  $c$);
end $$;
