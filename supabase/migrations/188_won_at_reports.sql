-- =====================================================================
--  188 · Daily report / 5:50 summary count quotations the way the list shows them
--   • quotations.won_at — when the quotation became Won (a trigger keeps it; old ones from the audit log)
--   • "Won" = every quotation won that day (a newer -R version won → the older one is not counted twice),
--     plus a lead / OBF win that has no won quotation that day
--   • "Quotations" = the ones dated that day (the date the list shows) or made that day;
--     CRM renewal drafts and ERP imports are not counted
-- =====================================================================
alter table public.quotations add column if not exists won_at timestamptz;
create index if not exists quotations_won_at_idx on public.quotations (won_at) where won_at is not null;

create or replace function public.quote_won_stamp()
 returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.status::text = 'won' then
    if tg_op = 'INSERT' then
      if new.import_batch is null and new.erp_by is null then new.won_at := coalesce(new.won_at, now()); end if;
    elsif old.status::text is distinct from 'won' then new.won_at := now();
    end if;
  else
    new.won_at := null;
  end if;
  return new;
end $$;
drop trigger if exists quotes_won_at on public.quotations;
create trigger quotes_won_at before insert or update of status on public.quotations
  for each row execute function public.quote_won_stamp();

-- old won quotations: the last "→ won" in the audit log, else the day it was made (CRM-made ones only)
with w as (
  select a.row_id::bigint id, max(a.at) at from public.audit_log a
   where a.table_name = 'quotations' and a.action = 'update' and a.changes->'status'->>1 = 'won'
   group by 1)
update public.quotations q set won_at = coalesce(w.at, q.created_at)
  from public.quotations q2 left join w on w.id = q2.id
 where q.id = q2.id and q.status::text = 'won' and q.won_at is null
   and q.import_batch is null and q.erp_by is null;

-- one row per win: a won quotation, or a lead / OBF win without one
create or replace function public.wins_between(ra timestamp with time zone, rb timestamp with time zone)
 returns table(k text, lead_id bigint, by_user uuid, company text, value numeric)
 language sql stable set search_path to 'public'
as $function$
  with qw as (
    select q.id, q.lead_id, q.owner_id, coalesce(l.company, q.to_party->>'name') company, q.grand_total
      from quotations q left join leads l on l.id = q.lead_id
     where q.won_at >= ra and q.won_at < rb and q.status::text = 'won'
       and not exists (select 1 from quotations c where c.revision_of = q.id and c.status::text = 'won'))
  select 'q' || qw.id, qw.lead_id, qw.owner_id, qw.company, qw.grand_total from qw
  union all
  select * from (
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
     where w.lead_id is null or w.lead_id not in (select qw.lead_id from qw where qw.lead_id is not null)
     order by w.k, w.at, (w.val is null)) x;
$function$;

-- the quotations a person made / dated on a day
create or replace function public.quotes_of_day(p_user uuid, dd date)
 returns table(n bigint, val numeric)
 language sql stable set search_path to 'public'
as $function$
  select count(*), coalesce(sum(x.grand_total), 0) from quotations x
   where x.owner_id = p_user and x.import_batch is null and x.erp_by is null and not x.ren_draft
     and (x.quote_date = dd
          or (x.created_at >= dd::timestamp at time zone 'Asia/Kolkata' and x.created_at < (dd + 1)::timestamp at time zone 'Asia/Kolkata'));
$function$;
revoke all on function public.quotes_of_day(uuid, date) from public, anon;
grant execute on function public.quotes_of_day(uuid, date) to authenticated;

CREATE OR REPLACE FUNCTION public.daily_report(p_day date DEFAULT NULL::date)
 RETURNS TABLE(user_id uuid, calls bigint, positive bigint, whatsapp bigint, emails bigint, quotes bigint, quote_value numeric, won bigint, payments numeric, tickets_resolved bigint, visits bigint, first_seen timestamp with time zone, last_seen timestamp with time zone, active_min integer)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  mgr boolean := public.is_manager(); me uuid := auth.uid();
  dd date := coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date);
  ra timestamptz := dd::timestamp at time zone 'Asia/Kolkata';
  rb timestamptz := (dd + 1)::timestamp at time zone 'Asia/Kolkata';
begin
  return query
  with u as (select p.id from profiles p where p.active and ((mgr and (public.sees_all() or p.id = any(public.my_people()))) or p.id = me)),
  w as (select w.by_user, count(*) n from public.wins_between(ra, rb) w group by 1)
  select u.id,
    (select count(distinct x.lead_id) from activities x where x.user_id = u.id and x.kind = 'call' and x.created_at >= ra and x.created_at < rb),
    (select count(distinct x.lead_id) from activities x where x.user_id = u.id and x.kind = 'call' and x.outcome in ('interested','quote','demo','won') and x.created_at >= ra and x.created_at < rb),
    (select count(*) from activities x where x.user_id = u.id and x.kind = 'whatsapp' and x.created_at >= ra and x.created_at < rb),
    (select count(*) from email_messages x where x.user_id = u.id and x.direction = 'out' and x.sent_state = 'sent' and x.created_at >= ra and x.created_at < rb),
    qd.n, qd.val,
    coalesce(w.n, 0),
    (select coalesce(sum(x.amount), 0) from payments x where x.created_by = u.id and x.created_at >= ra and x.created_at < rb),
    (select count(*) from tickets x where x.assignee_id = u.id and x.resolved_at >= ra and x.resolved_at < rb),
    (select count(*) from visits x where x.user_id = u.id and x.created_at >= ra and x.created_at < rb),
    att.first_seen, att.last_seen, coalesce(att.active_min, 0)
  from u cross join lateral public.quotes_of_day(u.id, dd) qd
    left join w on w.by_user = u.id
    left join attendance att on att.user_id = u.id and att.day = dd;
end $function$;

-- the 5:50 day summary counts quotations the same way
do $$
declare d text; o text;
begin
  select pg_get_functiondef('public.day_summary(date,bigint)'::regprocedure) into d; o := d;
  d := replace(d, '(select count(*) from quotations x where x.owner_id = u.id and x.created_at >= ra and x.created_at < rb and x.import_batch is null and x.status <> ''draft'') quotes',
                  '(select qd.n from public.quotes_of_day(u.id, dd) qd) quotes');
  d := replace(d, '(select coalesce(sum(x.grand_total), 0) from quotations x where x.owner_id = u.id and x.created_at >= ra and x.created_at < rb and x.import_batch is null and x.status <> ''draft'') quote_value',
                  '(select qd.val from public.quotes_of_day(u.id, dd) qd) quote_value');
  if d = o or position('quotes_of_day' in d) = 0 or (length(o) - length(replace(o, 'from quotations x where x.owner_id = u.id', ''))) / length('from quotations x where x.owner_id = u.id') <> 2
     or position('from quotations x where x.owner_id = u.id' in d) > 0 then
    raise exception 'day_summary: quotation lines not found';
  end if;
  execute d;
end $$;
