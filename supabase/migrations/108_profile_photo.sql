-- =====================================================================
--  108 · My profile: photo + a few more things about me
--   profiles: whatsapp, birthday ('MM-DD', no year), location, about (≤ 200), avatar_at
--   profile_avatars: one small picture per person (≈ 128 px WebP as data URL, < 60 KB),
--     kept out of profiles so the team list stays light — the app fetches a picture
--     only when avatar_at says it changed, and keeps it in the browser.
--   Who: every signed-in active user sees the pictures; each person changes only their own
--        (Admins any). Logged-out visitors: nothing.
-- =====================================================================
alter table public.profiles add column if not exists whatsapp  text check (whatsapp is null or length(whatsapp) <= 20);
alter table public.profiles add column if not exists birthday  text check (birthday is null or birthday ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');
alter table public.profiles add column if not exists location  text check (location is null or length(location) <= 60);
alter table public.profiles add column if not exists about     text check (about is null or length(about) <= 200);
alter table public.profiles add column if not exists avatar_at timestamptz;
-- profiles columns are granted one by one (else nobody can load profiles)
grant select (whatsapp, birthday, location, about, avatar_at) on public.profiles to authenticated;

create table if not exists public.profile_avatars (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  img        text not null check (img ~ '^data:image/(webp|jpeg|png);base64,' and length(img) < 60000),
  updated_at timestamptz not null default now()
);
alter table public.profile_avatars enable row level security;
drop policy if exists pav_select on public.profile_avatars;
drop policy if exists pav_write on public.profile_avatars;
create policy pav_select on public.profile_avatars for select to authenticated using ((select public.is_active()));
create policy pav_write  on public.profile_avatars for all to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()))
  with check ((user_id = (select auth.uid()) or (select public.is_admin())) and (select public.is_active()));
grant select, insert, update, delete on public.profile_avatars to authenticated;
revoke all on public.profile_avatars from anon;

-- a new / changed / removed picture → profiles.avatar_at, so every screen knows to fetch it again
create or replace function public.avatar_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('crm.sys', 'on', true);
  update profiles set avatar_at = case when tg_op = 'DELETE' then null else now() end
   where id = coalesce(new.user_id, old.user_id);
  perform set_config('crm.sys', 'off', true);
  return coalesce(new, old);
end $$;
revoke execute on function public.avatar_stamp() from public, anon, authenticated;
drop trigger if exists avatar_stamp on public.profile_avatars;
create trigger avatar_stamp after insert or update or delete on public.profile_avatars
  for each row execute function public.avatar_stamp();

-- only an Admin changes someone's team (a Manager moving himself into another team would see that team's data);
-- avatar_at is set only by the picture trigger above
do $do$
declare d text := pg_get_functiondef('public.guard_profile'::regproc);
        a text := 'or new.email is distinct from old.email or new.pages is distinct from old.pages then';
        b text := 'or new.email is distinct from old.email or new.pages is distinct from old.pages'
               || ' or new.team_id is distinct from old.team_id or new.avatar_at is distinct from old.avatar_at then';
begin
  if position('new.team_id is distinct from old.team_id' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'guard_profile: anchor not found'; end if;
  execute replace(d, a, b);
end $do$;
