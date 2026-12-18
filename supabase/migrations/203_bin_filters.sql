-- 203 · Recycle bin filters: what was deleted (Lead / Quotation / OBF …), who deleted it, when, and a text search.
-- recent_changes gets optional filters (old calls with only p_scope, p_limit work as before) and
-- returns kinds = the main record types deleted in that change, so the list can show and filter by type.

drop function if exists public.recent_changes(text, integer);
create or replace function public.recent_changes(p_scope text default 'mine', p_limit integer default 40,
  p_kind text default null, p_actor uuid default null, p_q text default null, p_days integer default null)
returns table(tx bigint, at timestamptz, actor uuid, summary text, rows integer, undone boolean, can boolean, why text, kinds text[])
language plpgsql stable security definer set search_path = public as $$
declare v_since interval; v_q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if auth.uid() is null or not public.is_active() then return; end if;
  if p_scope in ('team', 'bin') and not public.is_manager() then p_scope := 'mine'; end if;
  v_since := case when p_scope = 'mine' then interval '24 hours'
                  else make_interval(days => least(greatest(coalesce(p_days, 30), 1), 30)) end;
  return query
  with g as (
    select a.txid, min(a.at) at, max(a.actor::text)::uuid actor, count(*)::int n,
           array_agg(distinct a.table_name) filter (where a.action = 'delete' and a.table_name in ('leads','rfqs','quotations','products','orders','invoices',
             'tickets','renewals','tasks','message_templates','payments','obfs','purchase_orders','proformas')) del
    from audit_log a
    where a.txid is not null and a.undo_of is null and a.table_name = any(undo_tables())
      and a.at > now() - v_since
      and (p_scope <> 'mine' or a.actor = auth.uid())
    group by a.txid
  ), f as (
    select g.* from g
    where (p_scope <> 'bin' or (g.del is not null and not exists (select 1 from undo_state s where s.txid = g.txid)))
      and (p_kind is null or p_kind = any(g.del))
      and (p_actor is null or g.actor = p_actor)
  ), s as (
    select f.*, public.change_summary(f.txid) sm from f
    order by f.at desc
    limit case when v_q is null then least(greatest(p_limit, 1), 200) else 1000 end
  )
  select s.txid, s.at, s.actor, s.sm, s.n,
         exists (select 1 from undo_state u where u.txid = s.txid),
         public.undo_allowed(s.txid) is null, public.undo_allowed(s.txid), coalesce(s.del, '{}')
  from s
  where v_q is null or s.sm ilike '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by s.at desc
  limit least(greatest(p_limit, 1), 200);
end $$;
revoke all on function public.recent_changes(text, integer, text, uuid, text, integer) from public, anon;
grant execute on function public.recent_changes(text, integer, text, uuid, text, integer) to authenticated;
