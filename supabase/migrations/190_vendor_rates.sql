-- =====================================================================
--  190 · Ask vendors for rates (PC Builder step 2)
--   rate_asks    — one "ask vendors" request: the parts list + qty
--   rate_replies — one row per vendor in it: a private link (token) the vendor opens to type rates,
--                  or rates pasted / typed by the employee. rates = {"<item key>": price or null (not available)}
--   rate_ask_open / rate_ask_reply — the vendor's page (no login): only that vendor's own row is seen,
--                  never another vendor's rates, never our costs or margin
-- =====================================================================
create table if not exists public.rate_asks (
  id bigint generated always as identity primary key,
  title text not null check (length(btrim(title)) between 1 and 200),
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 60),
  qty int not null default 1 check (qty between 1 and 10000),
  note text check (note is null or length(note) <= 1000),
  source text not null default 'pcb' check (source in ('pcb', 'quote')),
  build jsonb check (build is null or (jsonb_typeof(build) = 'object' and length(build::text) <= 20000)),   -- the PC Builder's picks, to reopen it
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index if not exists rate_asks_by on public.rate_asks (created_by, created_at desc);

create table if not exists public.rate_replies (
  id bigint generated always as identity primary key,
  ask_id bigint not null references public.rate_asks(id) on delete cascade,
  vendor_id bigint references public.vendors(id) on delete set null,
  vendor_name text not null check (length(btrim(vendor_name)) between 1 and 200),
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  rates jsonb not null default '{}'::jsonb check (jsonb_typeof(rates) = 'object'),
  note text check (note is null or length(note) <= 1000),
  via text check (via in ('link', 'paste', 'hand')),
  sent_at timestamptz,
  replied_at timestamptz,
  n_submit int not null default 0,
  created_at timestamptz not null default now(),
  unique (ask_id, vendor_name)
);
create index if not exists rate_replies_ask on public.rate_replies (ask_id);
create index if not exists rate_replies_vendor on public.rate_replies (vendor_id, replied_at desc);

alter table public.rate_asks enable row level security;
alter table public.rate_replies enable row level security;
drop policy if exists ra_select on public.rate_asks;
drop policy if exists ra_insert on public.rate_asks;
drop policy if exists ra_update on public.rate_asks;
drop policy if exists ra_delete on public.rate_asks;
-- every active employee sees every request (so a rate asked last week is reused); the maker or a Manager changes it
create policy ra_select on public.rate_asks for select to authenticated using ((select public.is_active()));
create policy ra_insert on public.rate_asks for insert to authenticated with check ((select public.is_active()) and created_by = (select auth.uid()));
create policy ra_update on public.rate_asks for update to authenticated
  using ((select public.is_active()) and (created_by = (select auth.uid()) or (select public.is_manager())))
  with check ((select public.is_active()) and (created_by = (select auth.uid()) or (select public.is_manager())));
create policy ra_delete on public.rate_asks for delete to authenticated using (created_by = (select auth.uid()) or (select public.is_manager()));

drop policy if exists rr_select on public.rate_replies;
drop policy if exists rr_insert on public.rate_replies;
drop policy if exists rr_update on public.rate_replies;
drop policy if exists rr_delete on public.rate_replies;
create policy rr_select on public.rate_replies for select to authenticated using ((select public.is_active()));
create policy rr_insert on public.rate_replies for insert to authenticated with check ((select public.is_active())
  and exists (select 1 from public.rate_asks a where a.id = ask_id and (a.created_by = (select auth.uid()) or (select public.is_manager()))));
create policy rr_update on public.rate_replies for update to authenticated
  using ((select public.is_active()) and exists (select 1 from public.rate_asks a where a.id = ask_id and (a.created_by = (select auth.uid()) or (select public.is_manager()))))
  with check ((select public.is_active()));
create policy rr_delete on public.rate_replies for delete to authenticated
  using (exists (select 1 from public.rate_asks a where a.id = ask_id and (a.created_by = (select auth.uid()) or (select public.is_manager()))));
revoke all on public.rate_asks, public.rate_replies from public, anon;
grant select, insert, update, delete on public.rate_asks, public.rate_replies to authenticated;

-- the vendor's page: what to quote (their own row only)
create or replace function public.rate_ask_open(p_token text)
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r record;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select rr.vendor_name, rr.rates, rr.note, rr.replied_at, a.title, a.qty, a.note ask_note, a.expires_at,
         (select jsonb_agg(jsonb_build_object('k', i->>'k', 'desc', i->>'desc', 'qty', coalesce((i->>'qty')::int, a.qty))) from jsonb_array_elements(a.items) i) items,
         (select s.value->>'name' from settings s where s.key = 'company') co
    into r from rate_replies rr join rate_asks a on a.id = rr.ask_id where rr.token = p_token;
  if not found then return null; end if;
  return jsonb_build_object('vendor', r.vendor_name, 'title', r.title, 'qty', r.qty, 'note', r.ask_note, 'items', r.items,
    'rates', r.rates, 'my_note', r.note, 'replied_at', r.replied_at, 'expired', r.expires_at < now(), 'expires_at', r.expires_at, 'company', r.co);
end $$;

-- the vendor sends rates: numbers only, only for the asked items; the employee who asked gets a bell
create or replace function public.rate_ask_reply(p_token text, p_rates jsonb, p_note text default null)
 returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare rr record; keys text[]; clean jsonb := '{}'::jsonb; k text; v jsonb; n int := 0;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'This link is not valid'; end if;
  select x.*, a.items, a.expires_at, a.created_by, a.title, a.id aid into rr
    from rate_replies x join rate_asks a on a.id = x.ask_id where x.token = p_token for update of x;
  if not found then raise exception 'This link is not valid'; end if;
  if rr.expires_at < now() then raise exception 'This request has closed — please send the rates on WhatsApp'; end if;
  if rr.n_submit >= 20 then raise exception 'Too many changes — please send the rates on WhatsApp'; end if;
  if p_rates is null or jsonb_typeof(p_rates) <> 'object' then raise exception 'No rates'; end if;
  select array_agg(i->>'k') into keys from jsonb_array_elements(rr.items) i;
  for k, v in select * from jsonb_each(p_rates) loop
    continue when not (k = any(keys));
    if jsonb_typeof(v) = 'null' then clean := clean || jsonb_build_object(k, null);
    elsif jsonb_typeof(v) = 'number' and (v::text)::numeric > 0 and (v::text)::numeric < 10000000 then
      clean := clean || jsonb_build_object(k, round((v::text)::numeric, 2)); n := n + 1;
    end if;
  end loop;
  if clean = '{}'::jsonb then raise exception 'Please fill in at least one rate'; end if;
  update rate_replies set rates = clean, note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''), via = 'link',
         replied_at = now(), n_submit = n_submit + 1
   where id = rr.id;
  insert into notifications (user_id, kind, title, body, link, ref_id)
  values (rr.created_by, 'rates', '📥 ' || rr.vendor_name || ' ne rate bheje', rr.title || ' · ' || n || ' rate', '#/pcbuild/' || rr.aid, rr.aid);
  return jsonb_build_object('ok', true, 'n', n);
end $$;
revoke all on function public.rate_ask_open(text), public.rate_ask_reply(text, jsonb, text) from public;
grant execute on function public.rate_ask_open(text), public.rate_ask_reply(text, jsonb, text) to anon, authenticated;
