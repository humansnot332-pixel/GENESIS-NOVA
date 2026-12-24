-- ⏰ Tasks and follow-ups: an alert at the given time (v347)
-- Every minute: what fell due in the last 15 minutes → bell + phone notification; the app shows a card for it (taskalert.js).
create table if not exists public.task_alerts (
  kind text not null check (kind in ('task', 'followup')),
  ref_id bigint not null,
  due_at timestamptz not null,               -- moved to a new time ("10 min later") → alerts again
  at timestamptz not null default now(),
  primary key (kind, ref_id, due_at));
alter table public.task_alerts enable row level security;   -- no policies: only the server function uses it
revoke all on public.task_alerts from public, anon, authenticated;

create or replace function public.task_due_tick() returns integer
language plpgsql security definer set search_path to 'public' as $$
declare u record; n int := 0;
begin
  for u in
    with due as (
      select 'task'::text k, t.id, t.due_at at_, t.assignee_id who, t.title what, l.company co
        from tasks t left join leads l on l.id = t.lead_id
       where not t.done and t.due_at > now() - interval '15 minutes' and t.due_at <= now()
      union all
      select 'followup', l.id, l.next_follow_up, l.owner_id, 'Follow-up call', l.company
        from leads l
       where l.next_follow_up > now() - interval '15 minutes' and l.next_follow_up <= now()
         and l.status in ('new','contacted','interested','quote_sent','demo','negotiation')
    ), fresh as (
      insert into task_alerts(kind, ref_id, due_at)
      select d.k, d.id, d.at_ from due d join profiles p on p.id = d.who and p.active
      on conflict do nothing returning kind, ref_id, due_at
    )
    select d.who, count(*) c, min(d.k) k, min(d.id) id,
           min(d.what) what, min(d.co) co, min(d.at_) at_,
           string_agg(d.what || coalesce(' — ' || d.co, ''), ', ' order by d.at_, d.id) list
      from due d join fresh f on f.kind = d.k and f.ref_id = d.id and f.due_at = d.at_
     group by d.who
  loop
    if u.c = 1 then
      perform notify(u.who, 'task_due', '⏰ ' || left(u.what, 150),
        concat_ws(' · ', case when position(coalesce(u.co, '') in u.what) = 0 then u.co end, to_char(u.at_ at time zone 'Asia/Kolkata', 'FMHH12:MI am')), '#/tasks', u.id);
    else
      perform notify(u.who, 'task_due', '⏰ ' || u.c || ' tasks due', left(u.list, 400), '#/tasks');
    end if;
    n := n + 1;
  end loop;
  delete from task_alerts where at < now() - interval '30 days';
  return n;
end $$;
revoke all on function public.task_due_tick() from public, anon, authenticated;

-- not worth a backup
do $do$ declare s text := pg_get_functiondef('public.backup_tables()'::regprocedure); begin
  if s !~ 'task_alerts' then
    if position('''pc_backup''' in s) = 0 then raise exception 'backup_tables: skip list not found'; end if;
    execute replace(s, '''pc_backup''', '''pc_backup'', ''task_alerts''');
  end if;
end $do$;

do $do$ begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('crm-task-due', '* * * * *', 'select public.task_due_tick();');
  end if;
end $do$;
