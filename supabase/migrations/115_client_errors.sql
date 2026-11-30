-- =====================================================================
--  115 · App health: unexpected errors in the CRM (any page, any person) are recorded here,
--   so the Admin sees them (Settings → App health) instead of a silently broken page.
--   Same message from the same person within 10 minutes → one row with a count (n).
-- =====================================================================
create table if not exists public.client_errors (
  id       bigserial primary key,
  at       timestamptz not null default now(),
  last_at  timestamptz not null default now(),
  user_id  uuid references public.profiles(id) on delete set null,
  who      text,
  route    text,
  msg      text not null,
  stack    text,
  ua       text,
  n        int not null default 1
);
create index if not exists client_errors_last_idx on public.client_errors(last_at desc);
alter table public.client_errors enable row level security;
drop policy if exists cerr_select on public.client_errors;
create policy cerr_select on public.client_errors for select to authenticated using ((select public.is_admin()));
grant select on public.client_errors to authenticated;
revoke all on public.client_errors from anon;

create or replace function public.log_client_error(p_msg text, p_stack text default null, p_route text default null, p_ua text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if auth.uid() is null or coalesce(btrim(p_msg), '') = '' then return; end if;
  if (select count(*) from client_errors where user_id = auth.uid() and last_at > now() - interval '1 hour') >= 40 then return; end if;
  select id into v_id from client_errors where user_id = auth.uid() and msg = left(p_msg, 500) and last_at > now() - interval '10 minutes' limit 1;
  if v_id is not null then
    update client_errors set n = n + 1, last_at = now(), route = coalesce(left(p_route, 60), route) where id = v_id;
  else
    insert into client_errors(user_id, who, route, msg, stack, ua)
    values (auth.uid(), (select full_name from profiles where id = auth.uid()), left(p_route, 60), left(p_msg, 500), left(p_stack, 2000), left(p_ua, 200));
  end if;
  if random() < 0.02 then delete from client_errors where last_at < now() - interval '30 days'; end if;
end $$;
revoke all on function public.log_client_error(text, text, text, text) from public, anon;
grant execute on function public.log_client_error(text, text, text, text) to authenticated;
