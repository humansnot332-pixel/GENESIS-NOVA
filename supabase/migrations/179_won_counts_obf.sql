-- 179 (16 Dec 2026): "Won" in the Daily report / day summary counts OBF approvals for the OBF's owner.
-- Before: only activities by the person themself (outcome 'won' / "Status → Won") counted, so a deal won through
-- OBF approval (the Director approves → system activity under the Director's name) never showed for the salesperson.
-- Now one list of wins for a day: manual "won" marks + approved OBFs (credited to the OBF owner), one per customer
-- (the first of the day). daily_report and day_summary keep their bodies; only the "won" parts are swapped in place.

create or replace function public.wins_between(ra timestamptz, rb timestamptz)
returns table(k text, lead_id bigint, by_user uuid, company text, value numeric)
language sql stable set search_path = public as $$
  select distinct on (w.k) w.k, w.lead_id, w.by_user, coalesce(l.company, w.cname), coalesce(w.val, l.deal_value)
    from (
      select 'l' || a.lead_id as k, a.lead_id, a.user_id as by_user, null::text as cname, null::numeric as val, a.created_at as at
        from activities a
       where (a.outcome = 'won' or a.body = 'Status → Won') and a.lead_id is not null
         and a.created_at >= ra and a.created_at < rb
      union all
      select coalesce('l' || o.lead_id, 'o' || o.id), o.lead_id, o.owner_id, o.customer->>'name', o.grand_total, o.decided_at
        from obfs o
       where o.status = 'approved' and o.decided_at >= ra and o.decided_at < rb
    ) w
    left join leads l on l.id = w.lead_id
   order by w.k, w.at, (w.val is null);
$$;
revoke all on function public.wins_between(timestamptz, timestamptz) from public, anon;
grant execute on function public.wins_between(timestamptz, timestamptz) to authenticated, service_role;

do $m$
declare
  d text; a int; b int;
  old_cnt constant text := $q$(select count(*) from activities x where x.user_id = u.id and (x.outcome = 'won' or x.body = 'Status → Won') and x.created_at >= ra and x.created_at < rb)$q$;
  new_cnt constant text := $q$(select count(*) from public.wins_between(ra, rb) w where w.by_user = u.id)$q$;
begin
  -- daily_report: the per-person count
  d := pg_get_functiondef('public.daily_report'::regproc);
  if position(new_cnt in d) = 0 then                                   -- not done yet (safe to run twice)
    if position(old_cnt in d) = 0 then raise exception '179: daily_report won count not found'; end if;
    execute replace(d, old_cnt, new_cnt);
  end if;

  -- day_summary: the per-person count + the "won" list
  d := pg_get_functiondef('public.day_summary'::regproc);
  if position(new_cnt in d) > 0 then return; end if;
  if position(old_cnt in d) = 0 then raise exception '179: day_summary won count not found'; end if;
  d := replace(d, old_cnt, new_cnt);
  a := position($q$select coalesce(jsonb_agg(jsonb_build_object('company', l.company, 'value', l.deal_value, 'by', x.user_id)$q$ in d);
  b := position('join leads l on l.id = x.lead_id;' in d);
  if a = 0 or b = 0 or b < a then raise exception '179: day_summary won list not found'; end if;
  d := substr(d, 1, a - 1)
    || $q$select coalesce(jsonb_agg(jsonb_build_object('company', w.company, 'value', w.value, 'by', w.by_user) order by w.value desc nulls last), '[]'::jsonb)
    into won
    from public.wins_between(ra, rb) w
   where tm is null or w.by_user = any(tm);$q$
    || substr(d, b + length('join leads l on l.id = x.lead_id;'));
  execute d;
end $m$;
