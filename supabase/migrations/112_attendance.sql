-- =====================================================================
--  112 · Attendance that knows the office rules + leave + attendance tickets
--   Rules (settings 'attendance', Admin can change): office 09:30–18:00, a full day = 8h30 in office
--   (first CRM open → last seen), 15 min grace for "late", under 4h15 = half day. Between 4h15 and
--   8h30 is "Short" — NOT an automatic half day: the person can raise an attendance ticket and an
--   Admin decides. Weekly off: every Sunday + 2nd and 4th Saturday. Holidays: Admin's list.
--   Leave: apply → every Admin (Admin / Director / IT Head) gets it in the bell + phone → approve /
--   reject → the person is told. Attendance ticket: "left early but worked", "forgot to log out",
--   "missed login" … → Admin approves → that day is corrected (who / why kept).
--   Everyone sees only their own; Admins everyone; a team Manager his team (read only).
-- =====================================================================
insert into public.settings(key, value, updated_at)
values ('attendance', '{"start":"09:30","end":"18:00","full_min":510,"grace_min":15,"half_min":255,"sat_off":[2,4],"sun_off":true}', now())
on conflict (key) do nothing;

-- ---------------------------------------------------------------- holidays
create table if not exists public.holidays (
  day        date primary key,
  name       text not null check (length(btrim(name)) between 1 and 80),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.holidays enable row level security;
drop policy if exists hol_select on public.holidays;
drop policy if exists hol_write on public.holidays;
create policy hol_select on public.holidays for select to authenticated using ((select public.is_active()));
create policy hol_write  on public.holidays for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
grant select, insert, update, delete on public.holidays to authenticated;
revoke all on public.holidays from anon;

-- ---------------------------------------------------------------- corrections on a day (from an approved ticket)
alter table public.attendance add column if not exists status_override text check (status_override in ('present', 'half_day', 'absent'));
alter table public.attendance add column if not exists override_note text check (override_note is null or length(override_note) <= 300);
alter table public.attendance add column if not exists override_by uuid references public.profiles(id) on delete set null;

-- ---------------------------------------------------------------- leave
create table if not exists public.leave_requests (
  id          bigserial primary key,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  from_day    date not null,
  to_day      date not null,
  kind        text not null check (kind in ('casual', 'sick', 'earned', 'unpaid', 'wfh')),
  half        text check (half in ('first', 'second')),
  reason      text check (reason is null or length(reason) <= 500),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  note        text check (note is null or length(note) <= 300),
  created_at  timestamptz not null default now(),
  check (to_day >= from_day and to_day - from_day <= 60),
  check (half is null or from_day = to_day)
);
create index if not exists leave_user_idx on public.leave_requests(user_id, from_day desc);
alter table public.leave_requests enable row level security;
drop policy if exists leave_select on public.leave_requests;
create policy leave_select on public.leave_requests for select to authenticated
  using (user_id = any ((select public.my_people())::uuid[]) or (select public.sees_all()));
grant select on public.leave_requests to authenticated;
revoke all on public.leave_requests from anon;

-- ---------------------------------------------------------------- attendance tickets
create table if not exists public.att_requests (
  id          bigserial primary key,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  day         date not null,
  issue       text not null check (issue in ('left_early', 'forgot_logout', 'missed_login', 'worked_outside', 'other')),
  want        text not null default 'present' check (want in ('present', 'half_day')),
  in_time     time,
  out_time    time,
  reason      text not null check (length(btrim(reason)) between 3 and 500),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  note        text check (note is null or length(note) <= 300),
  created_at  timestamptz not null default now()
);
create index if not exists attreq_user_idx on public.att_requests(user_id, day desc);
alter table public.att_requests enable row level security;
drop policy if exists attreq_select on public.att_requests;
create policy attreq_select on public.att_requests for select to authenticated
  using (user_id = any ((select public.my_people())::uuid[]) or (select public.sees_all()));
grant select on public.att_requests to authenticated;
revoke all on public.att_requests from anon;

-- ---------------------------------------------------------------- helpers
create or replace function public.att_cfg() returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"start":"09:30","end":"18:00","full_min":510,"grace_min":15,"half_min":255,"sat_off":[2,4],"sun_off":true}'::jsonb
         || coalesce((select value from settings where key = 'attendance'), '{}'::jsonb)
$$;
-- tell every Admin (Admin / Director / IT Head)
create or replace function public.att_tell_admins(p_kind text, p_title text, p_body text, p_link text, p_ref bigint) returns void
language sql security definer set search_path = public as $$
  insert into notifications(user_id, kind, title, body, link, ref_id)
  select p.id, p_kind, p_title, p_body, p_link, p_ref from profiles p where p.active and p.role = 'admin' and p.id <> auth.uid()
$$;
revoke all on function public.att_tell_admins(text, text, text, text, bigint) from public, anon, authenticated;

-- every day of a range for one person, with its status
create or replace function public.att_days(p_user uuid, p_from date, p_to date)
returns table(day date, dow int, off boolean, holiday text, leave_kind text, leave_half text, first_seen timestamptz, last_seen timestamptz,
              active_min int, span_min int, late boolean, status text, override_note text, req_status text)
language sql stable security definer set search_path = public as $$
  with c as (select public.att_cfg() v),
  t as (select (now() at time zone 'Asia/Kolkata')::date td),
  d as (select g::date as day from generate_series(p_from, p_to, interval '1 day') g),
  x as (
    select d.day, extract(isodow from d.day)::int as dow,
           ((extract(isodow from d.day) = 7 and coalesce((c.v->>'sun_off')::boolean, true))
            or (extract(isodow from d.day) = 6 and ((extract(day from d.day)::int - 1) / 7 + 1) in (select jsonb_array_elements_text(c.v->'sat_off')::int))) as off,
           h.name as holiday,
           lv.kind as leave_kind, lv.half as leave_half,
           a.first_seen, a.last_seen, a.active_min, a.status_override, a.override_note,
           case when a.first_seen is null then null else greatest(0, round(extract(epoch from a.last_seen - a.first_seen) / 60))::int end as span_min,
           case when a.first_seen is null then false
                else (a.first_seen at time zone 'Asia/Kolkata')::time > ((c.v->>'start')::time + make_interval(mins => (c.v->>'grace_min')::int)) end as late,
           (select r.status from att_requests r where r.user_id = p_user and r.day = d.day and r.status <> 'cancelled' order by r.id desc limit 1) as req_status,
           c.v, t.td
      from d cross join c cross join t
      left join holidays h on h.day = d.day
      left join lateral (select l.kind, l.half from leave_requests l where l.user_id = p_user and l.status = 'approved'
                          and d.day between l.from_day and l.to_day order by l.id desc limit 1) lv on true
      left join attendance a on a.user_id = p_user and a.day = d.day)
  select x.day, x.dow, x.off, x.holiday, x.leave_kind, x.leave_half, x.first_seen, x.last_seen, coalesce(x.active_min, 0), x.span_min, x.late,
         case
           when x.status_override is not null then x.status_override
           when x.leave_kind is not null and x.leave_half is null then case when x.leave_kind = 'wfh' then 'wfh' else 'leave' end
           when x.off or x.holiday is not null then case when x.first_seen is not null then 'off_worked' when x.holiday is not null then 'holiday' else 'off' end
           when x.first_seen is null then case when x.day < x.td then 'absent' when x.day = x.td then 'not_yet' else 'upcoming' end
           when x.day = x.td then 'today'
           when x.leave_half is not null then 'half_leave'
           when x.span_min >= (x.v->>'full_min')::int then 'present'
           when x.span_min >= (x.v->>'half_min')::int then 'short'
           else 'half_day'
         end,
         x.override_note, x.req_status
    from x order by x.day
$$;
revoke all on function public.att_days(uuid, date, date) from public, anon, authenticated;

-- my (or, for Admins / a team Manager, someone's) month
create or replace function public.attendance_month(p_user uuid default null, p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := coalesce(p_user, auth.uid()); m date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date;
begin
  if not public.is_active() then raise exception 'Permission denied'; end if;
  if u <> auth.uid() and not (public.sees_all() or u = any(public.my_people())) then raise exception 'Permission denied'; end if;
  return jsonb_build_object('cfg', public.att_cfg(), 'month', m, 'user', u,
    'days', coalesce((select jsonb_agg(to_jsonb(d) order by d.day) from public.att_days(u, m, (m + interval '1 month - 1 day')::date) d), '[]'::jsonb),
    'leaves', coalesce((select jsonb_agg(to_jsonb(l) order by l.from_day desc) from (select * from leave_requests where user_id = u order by from_day desc limit 30) l), '[]'::jsonb),
    'tickets', coalesce((select jsonb_agg(to_jsonb(r) order by r.day desc) from (select * from att_requests where user_id = u order by day desc limit 30) r), '[]'::jsonb),
    'holidays', coalesce((select jsonb_agg(jsonb_build_object('day', h.day, 'name', h.name) order by h.day) from holidays h where h.day >= m - 31 and h.day < m + 400), '[]'::jsonb));
end $$;
revoke all on function public.attendance_month(uuid, date) from public, anon;
grant execute on function public.attendance_month(uuid, date) to authenticated;

-- the whole team's month in one go (Admins: everyone; a team Manager: his team)
create or replace function public.attendance_team(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date;
begin
  if not (public.sees_all() or public.team_mgr()) then raise exception 'Permission denied'; end if;
  return jsonb_build_object('month', m, 'cfg', public.att_cfg(), 'people', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'days', (
             select jsonb_agg(jsonb_build_object('d', d.day, 's', d.status, 'in', d.first_seen, 'span', d.span_min, 'late', d.late) order by d.day)
               from public.att_days(p.id, m, (m + interval '1 month - 1 day')::date) d)) order by p.full_name)
      from profiles p where p.active and (public.sees_all() or p.id = any(public.my_people()))), '[]'::jsonb),
    'pending', jsonb_build_object(
      'leaves', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at) from leave_requests l where l.status = 'pending'
                          and (public.sees_all() or l.user_id = any(public.my_people()))), '[]'::jsonb),
      'tickets', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from att_requests r where r.status = 'pending'
                          and (public.sees_all() or r.user_id = any(public.my_people()))), '[]'::jsonb)));
end $$;
revoke all on function public.attendance_team(date) from public, anon;
grant execute on function public.attendance_team(date) to authenticated;

-- ---------------------------------------------------------------- leave: apply / decide / cancel
create or replace function public.leave_apply(p_from date, p_to date, p_kind text, p_half text default null, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); nid bigint; td date := (now() at time zone 'Asia/Kolkata')::date; n int;
begin
  if not public.is_active() then raise exception 'Permission denied'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Dates sahi chuno'; end if;
  if p_from < td - 30 then raise exception 'Itni purani leave apply nahi ho sakti (30 din tak)'; end if;
  if exists (select 1 from leave_requests where user_id = me and status in ('pending', 'approved') and daterange(from_day, to_day, '[]') && daterange(p_from, p_to, '[]')) then
    raise exception 'In dates ki leave pehle se apply / approve hai';
  end if;
  insert into leave_requests(user_id, from_day, to_day, kind, half, reason)
  values (me, p_from, p_to, p_kind, case when p_from = p_to then nullif(p_half, '') end, nullif(btrim(coalesce(p_reason, '')), '')) returning id into nid;
  n := (select count(*) from generate_series(p_from, p_to, interval '1 day'));
  perform public.att_tell_admins('leave', '🌴 Leave request · ' || (select full_name from profiles where id = me),
    initcap(p_kind) || ' · ' || to_char(p_from, 'DD Mon') || case when p_to > p_from then ' – ' || to_char(p_to, 'DD Mon') || ' (' || n || ' din)' else coalesce(' · ' || p_half || ' half', '') end
    || coalesce(' — ' || left(p_reason, 120), ''), '#/attendance', nid);
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

create or replace function public.leave_decide(p_id bigint, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r leave_requests;
begin
  if not public.is_admin() then raise exception 'Sirf Admin / Director / IT Head approve kar sakte hain'; end if;
  update leave_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_id and status = 'pending' returning * into r;
  if r.id is null then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
  insert into notifications(user_id, kind, title, body, link, ref_id)
  values (r.user_id, 'leave', case when p_approve then '✅ Leave approve ho gayi' else '❌ Leave reject hui' end,
          to_char(r.from_day, 'DD Mon') || case when r.to_day > r.from_day then ' – ' || to_char(r.to_day, 'DD Mon') else '' end
          || ' · ' || (select full_name from profiles where id = auth.uid()) || coalesce(' — ' || r.note, ''), '#/attendance', r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.leave_cancel(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update leave_requests set status = 'cancelled' where id = p_id and user_id = auth.uid() and public.is_active()
     and (status = 'pending' or (status = 'approved' and from_day > (now() at time zone 'Asia/Kolkata')::date));
  return jsonb_build_object('ok', found);
end $$;

-- ---------------------------------------------------------------- attendance tickets: raise / decide
create or replace function public.att_request(p_day date, p_issue text, p_want text, p_in time, p_out time, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); nid bigint; td date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_active() then raise exception 'Permission denied'; end if;
  if p_day is null or p_day > td or p_day < td - 45 then raise exception 'Pichhle 45 din ke andar ka din chuno'; end if;
  if exists (select 1 from att_requests where user_id = me and day = p_day and status = 'pending') then raise exception 'Is din ka ticket pehle se pending hai'; end if;
  insert into att_requests(user_id, day, issue, want, in_time, out_time, reason)
  values (me, p_day, p_issue, coalesce(nullif(p_want, ''), 'present'), p_in, p_out, btrim(p_reason)) returning id into nid;
  perform public.att_tell_admins('attendance', '🕘 Attendance ticket · ' || (select full_name from profiles where id = me),
    to_char(p_day, 'DD Mon') || ' · ' || replace(p_issue, '_', ' ') || coalesce(' · ' || to_char(p_in, 'HH12:MI am'), '') || coalesce(' – ' || to_char(p_out, 'HH12:MI am'), '')
    || ' — ' || left(p_reason, 120), '#/attendance', nid);
  return jsonb_build_object('ok', true, 'id', nid);
end $$;

create or replace function public.att_decide(p_id bigint, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r att_requests; tz text := 'Asia/Kolkata';
begin
  if not public.is_admin() then raise exception 'Sirf Admin / Director / IT Head decide kar sakte hain'; end if;
  update att_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_id and status = 'pending' returning * into r;
  if r.id is null then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
  if p_approve then
    insert into attendance(user_id, day, first_seen, last_seen, active_min, status_override, override_note, override_by)
    values (r.user_id, r.day,
            ((r.day + coalesce(r.in_time, '09:30'::time))::timestamp at time zone tz),
            ((r.day + coalesce(r.out_time, '18:00'::time))::timestamp at time zone tz), 0,
            r.want, left('Ticket #' || r.id || ': ' || r.reason, 300), auth.uid())
    on conflict (user_id, day) do update set
      first_seen = least(attendance.first_seen, coalesce(excluded.first_seen, attendance.first_seen)),
      last_seen  = case when r.out_time is not null then greatest(attendance.last_seen, excluded.last_seen) else attendance.last_seen end,
      status_override = excluded.status_override, override_note = excluded.override_note, override_by = excluded.override_by;
  end if;
  insert into notifications(user_id, kind, title, body, link, ref_id)
  values (r.user_id, 'attendance', case when p_approve then '✅ Attendance theek ho gayi' else '❌ Attendance ticket reject' end,
          to_char(r.day, 'DD Mon') || ' · ' || (select full_name from profiles where id = auth.uid()) || coalesce(' — ' || nullif(btrim(coalesce(p_note, '')), ''), ''), '#/attendance', r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.att_request_cancel(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update att_requests set status = 'cancelled' where id = p_id and user_id = auth.uid() and status = 'pending' and public.is_active();
  return jsonb_build_object('ok', found);
end $$;

-- the CRM is open in a background tab / the app is in the background → keep "last seen" honest
-- (only the time in office moves; "active" minutes stay for real use)
create or replace function public.att_ping() returns void
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if auth.uid() is null or not public.is_active() then return; end if;
  insert into attendance(user_id, day, first_seen, last_seen, active_min) values (auth.uid(), d, now(), now(), 0)
  on conflict (user_id, day) do update set last_seen = greatest(attendance.last_seen, now());
end $$;

revoke all on function public.leave_apply(date, date, text, text, text), public.leave_decide(bigint, boolean, text), public.leave_cancel(bigint),
  public.att_request(date, text, text, time, time, text), public.att_decide(bigint, boolean, text), public.att_request_cancel(bigint), public.att_ping() from public, anon;
grant execute on function public.leave_apply(date, date, text, text, text), public.leave_decide(bigint, boolean, text), public.leave_cancel(bigint),
  public.att_request(date, text, text, time, time, text), public.att_decide(bigint, boolean, text), public.att_request_cancel(bigint), public.att_ping() to authenticated;

-- everyone gets the Attendance page (and their own Daily report)
update public.profiles set pages = array_append(pages, 'attendance') where pages is not null and not ('attendance' = any(pages));
update public.profiles set pages = array_append(pages, 'daily') where pages is not null and not ('daily' = any(pages));
