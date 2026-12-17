-- =====================================================================
--  189 · "Won" counts every quotation marked Won that day — an older version and its -R revision both count
-- =====================================================================
create or replace function public.wins_between(ra timestamp with time zone, rb timestamp with time zone)
 returns table(k text, lead_id bigint, by_user uuid, company text, value numeric)
 language sql stable set search_path to 'public'
as $function$
  with qw as (
    select q.id, q.lead_id, q.owner_id, coalesce(l.company, q.to_party->>'name') company, q.grand_total
      from quotations q left join leads l on l.id = q.lead_id
     where q.won_at >= ra and q.won_at < rb and q.status::text = 'won')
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
