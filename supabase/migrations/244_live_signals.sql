-- 244 · Live updates: the database says what changed, only when something changed
--   Before, the Realtime server asked the database twice a second "what changed in these 28 tables, and who may see it?" — also when
--   nothing had changed; that was the largest load on the database. Now a trigger sends a short signal to private lines:
--     user:<id>  that person     all  people who see everything (admin, manager without a team)     staff  every active person but HR
--     (HR has no sales pages: what everybody should know reaches HR on their own line)
--   A signal carries the table, the row's id and (lead / RFQ) who holds it — no names, amounts or text; the page then asks for what it
--   shows, so the row rules decide as always. It goes only to those who may see the row (the same rules as the
--   tables' own; a free lead / RFQ goes to everybody, of whatever category).
--   Only a person's own notification / own mail result carries its text, on their own line.
--   A signal can never stop a save: any error in it is only written to the log.
set local lock_timeout = '8s';

-- who may listen to which line
create or replace function public.live_ok(p_topic text) returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if auth.uid() is null or not is_active() then return false; end if;
  return (p_topic = 'staff' and pool_ok()) or p_topic = 'user:' || auth.uid()::text or (p_topic = 'all' and sees_all());
end $f$;
revoke all on function public.live_ok(text) from public, anon;
grant execute on function public.live_ok(text) to authenticated;
drop policy if exists crm_live_read on realtime.messages;
create policy crm_live_read on realtime.messages for select to authenticated using (extension = 'broadcast' and (select public.live_ok((select realtime.topic()))));
-- (no insert policy: nobody can send on these lines from a browser)

-- the tables of the pages. Arguments: 1 = whose row it is (uuid[], x = the row), 2 = flags, 3 = when everybody may see it (x = the row)
--   open: everybody may see it while "only own data" is off · all: also to those who see everything · lock: a lead / RFQ that people lock
--   staff: for everybody, HR too · obf: also the OBF approvers · hr: also HR + admins (only them and the person) · att: also HR
create or replace function public.live_sig() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare
  fl text[] := string_to_array(tg_argv[1], ' '); al boolean := 'all' = any(fl); lk boolean := 'lock' = any(fl);
  wide text; src text; more text := ''; r record;
begin
  if tg_op = 'UPDATE' then perform 1 from new_t limit 1; elsif tg_op = 'INSERT' then perform 1 from new_t limit 1; else perform 1 from old_t limit 1; end if;
  if not found then return null; end if;
  begin
    wide := case when 'open' = any(fl) and not own_only() then 'true' else coalesce(tg_argv[2], 'false') end;
    src := case when tg_op = 'UPDATE' then
      format('select x.id, (%s) || (%s) p, (%s) wide, %s lk, %s j from new_t x join old_t y on y.id = x.id', tg_argv[0], replace(tg_argv[0], 'x.', 'y.'), wide,
        case when lk then '(x.owner_id is distinct from y.owner_id or x.lock_until is distinct from y.lock_until)' else 'false' end,
        case when lk then $j$jsonb_build_object('id', x.id, 'o', x.owner_id, 'w', y.owner_id, 'lu', x.lock_until, 'lk', x.owner_id is distinct from y.owner_id or x.lock_until is distinct from y.lock_until)$j$ else $j$jsonb_build_object('id', x.id)$j$ end)
    else
      format('select x.id, (%s) p, (%s) wide, false lk, %s j from %s x', tg_argv[0], wide,
        case when lk then $j$jsonb_build_object('id', x.id, 'o', x.owner_id, 'lu', x.lock_until)$j$ else $j$jsonb_build_object('id', x.id)$j$ end,
        case when tg_op = 'INSERT' then 'new_t' else 'old_t' end)
    end;
    if 'obf' = any(fl) then more := more || $m$ union select r.id, a::uuid from r, settings s, jsonb_array_elements_text(coalesce(s.value->'approvers', '[]')) a where s.key = 'obf' and not r.wide$m$; end if;
    if 'hr' = any(fl) then more := more || $m$ union select r.id, h.id from r, profiles h where h.role::text in ('admin', 'hr') or 'hr' = any(coalesce(h.pages, '{}'))$m$; end if;
    if 'att' = any(fl) then more := more || $m$ union select r.id, h.id from r, profiles h where h.role::text = 'hr'$m$; end if;
    for r in execute format($q$
      with r as materialized (%s),
      u as (select distinct r.id, v.u from r, unnest(r.p) v(u) where v.u is not null and not r.wide),
      w as (select id, u from u
            union select u.id, m.id from u join profiles o on o.id = u.u join profiles m on m.team_id = o.team_id and m.role::text = 'manager'%s),
      t as (select id, 'staff' topic, false lk from r where wide
            union all select id, 'staff', true from r where lk and not wide
            union all select id, 'all', false from r where not wide and %L
            union all select r.id, 'user:' || h.id, false from r, profiles h where r.wide and %L and h.active and h.role::text = 'hr'
            union all select w.id, 'user:' || m.id, false from w join profiles m on m.id = w.u and m.active
                       and not (%L and (m.role::text = 'admin' or (m.role::text = 'manager' and m.team_id is null))))
      select t.topic, t.lk, case when count(*) <= 40 then jsonb_agg(case when t.lk then r.j - 'w' - 'lk' else r.j end order by r.id) end rows from t join r on r.id = t.id group by 1, 2$q$, src, more, al, 'staff' = any(fl), al)
    loop
      continue when r.lk and r.rows is null;
      perform realtime.send(jsonb_build_object('t', tg_table_name, 'op', case when r.lk then 'LOCK' when r.rows is null then 'BULK' else tg_op end, 'r', r.rows), 'c', r.topic, true);
    end loop;
  exception when others then raise warning 'live signal %: %', tg_table_name, sqlerrm;
  end;
  return null;
end $f$;

-- my mail: only "something changed", once per person and statement
create or replace function public.live_mail() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  begin
    perform realtime.send(jsonb_build_object('t', tg_table_name, 'op', tg_op), 'c', 'user:' || u.user_id, true) from (select distinct user_id from new_t where user_id is not null) u;
  exception when others then raise warning 'live signal %: %', tg_table_name, sqlerrm;
  end;
  return null;
end $f$;

-- one row at a time: notification, sent mail, chat, settings, a person's profile
create or replace function public.live_row() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare t text := tg_table_name; x jsonb; hr text[];
begin
  begin
    if t in ('settings', 'profiles') then hr := array(select 'user:' || h.id from profiles h where h.active and h.role::text = 'hr') || 'staff'::text; end if;
    if t = 'notifications' then
      perform realtime.send(jsonb_build_object('t', t, 'op', tg_op, 'r', jsonb_build_array(jsonb_build_object('id', new.id, 'kind', new.kind, 'title', left(new.title, 300), 'body', left(new.body, 500), 'link', new.link, 'ref_id', new.ref_id))), 'c', 'user:' || new.user_id, true);
    elsif t = 'email_outbox' then
      perform realtime.send(jsonb_build_object('t', t, 'op', tg_op, 'r', jsonb_build_array(jsonb_build_object('id', new.id, 'status', new.status, 'subject', left(new.subject, 200), 'error', left(new.error, 300)))), 'c', 'user:' || new.user_id, true);
    elsif t = 'chat_messages' then      -- not the text: the open chat asks for the message itself
      perform realtime.send(jsonb_build_object('t', t, 'op', tg_op, 'r', jsonb_build_array(jsonb_build_object('id', new.id, 'c', new.chat_id, 's', new.sent))), 'c', 'user:' || m.user_id, true)
         from chat_members m where m.chat_id = new.chat_id and m.left_at is null and (new.sent or m.user_id = new.user_id);
    elsif t = 'chat_members' and tg_op = 'UPDATE' then
      perform realtime.send(jsonb_build_object('t', t, 'op', tg_op, 'r', jsonb_build_array(jsonb_build_object('c', new.chat_id, 'u', new.user_id, 'read', new.last_read_at, 'left', new.left_at))), 'c', 'user:' || m.user_id, true)
         from chat_members m where m.chat_id = new.chat_id and (m.left_at is null or m.user_id = new.user_id);
    elsif t = 'chat_members' then
      x := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
      perform realtime.send(jsonb_build_object('t', t, 'op', tg_op, 'r', jsonb_build_array(jsonb_build_object('c', x->'chat_id', 'u', x->'user_id'))), 'c', 'user:' || (x->>'user_id'), true);
    elsif t = 'settings' then
      x := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
      perform realtime.send(jsonb_build_object('t', t, 'op', tg_op, 'r', jsonb_build_array(jsonb_build_object('key', x->'key', 'by', x->'updated_by'))), 'c', l, true) from unnest(hr) l;
    elsif t = 'profiles' then
      x := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
      perform realtime.send(jsonb_build_object('t', t, 'op', tg_op, 'r', jsonb_build_array(jsonb_build_object('id', x->'id', 'intro', tg_op = 'UPDATE' and (to_jsonb(old)->'intro_at') is distinct from (x->'intro_at')))), 'c', l, true) from unnest(hr) l;
    end if;
  exception when others then raise warning 'live signal %: %', t, sqlerrm;
  end;
  return null;
end $f$;
revoke all on function public.live_sig() from public, anon, authenticated;
revoke all on function public.live_mail() from public, anon, authenticated;
revoke all on function public.live_row() from public, anon, authenticated;

do $do$
declare
  c record; own text := 'array[x.owner_id]';
  cust text := 'array[x.owner_id, (select l.owner_id from leads l where l.id = x.lead_id)]';      -- its own person + the customer's
  -- a quotation from the old ERP belongs to the person who made it there; to the customer's person only when that is nobody else of today's team
  quot text := 'array[x.owner_id] || case when x.import_batch is not null then array(select p.id from profiles p where name_key(p.full_name) = x.erp_by)
    || case when x.erp_by is null or not exists (select 1 from profiles p where p.active and name_key(p.full_name) = x.erp_by) then array[(select l.owner_id from leads l where l.id = x.lead_id)] end end';
  line text := ' || array(select n.owner_id from lead_lines n where n.lead_id = %s and n.lock_until > now())';
begin
  for c in select * from (values
    ('leads',             own || format(line, 'x.id'),        'open all lock', 'x.owner_id is null'),
    ('rfqs',              own,                                'open all lock', 'x.owner_id is null'),
    ('quotations',        quot,                               'open all', null),
    ('proformas',         own,                                'open all', null),
    ('orders',            cust || format(line, 'x.lead_id'),  'open all', null),
    ('invoices',          cust || format(line, 'x.lead_id'),  'open all', null),
    ('payments',          'array(select i.owner_id from invoices i where i.id = x.invoice_id union select l.owner_id from invoices i join leads l on l.id = i.lead_id where i.id = x.invoice_id)', 'open all', null),
    ('renewals',          cust,                               'open all', null),
    ('tickets',           'array[x.assignee_id, x.created_by, (select l.owner_id from leads l where l.id = x.lead_id)]', 'open all', 'x.assignee_id is null'),
    ('tasks',             'array[x.assignee_id, x.created_by]', 'all', null),
    ('obfs',              own,                                'all obf', null),
    ('purchase_orders',   own,                                'all obf', null),
    ('lock_requests',     'array[x.requester, x.holder]',     'all', null),
    ('message_templates', own,                                'staff', 'x.is_shared'),
    ('products',          '''{}''::uuid[]',                   'staff', 'true'),
    ('announcements',     '''{}''::uuid[]',                   'staff', 'true'),
    ('att_requests',      'array[x.user_id]',                 'all att', null),
    ('leave_requests',    'array[x.user_id]',                 'all att', null),
    ('att_late_asks',     'array[x.user_id, x.reviewer]',     'all att', null),
    ('emp_docs',          'array[x.user_id]',                 'hr', null),
    ('emp_letters',       'array[case when x.status <> ''draft'' then x.user_id end]', 'hr', null),
    ('emp_resign',        'array[x.user_id]',                 'hr', null)
  ) v(t, p, f, w) loop
    execute format('drop trigger if exists live_i on public.%1$I; drop trigger if exists live_u on public.%1$I; drop trigger if exists live_d on public.%1$I', c.t);
    execute format('create trigger live_i after insert on public.%I referencing new table as new_t for each statement execute function public.live_sig(%L, %L, %L)', c.t, c.p, c.f, coalesce(c.w, 'false'));
    execute format('create trigger live_u after update on public.%I referencing old table as old_t new table as new_t for each statement execute function public.live_sig(%L, %L, %L)', c.t, c.p, c.f, coalesce(c.w, 'false'));
    execute format('create trigger live_d after delete on public.%I referencing old table as old_t for each statement execute function public.live_sig(%L, %L, %L)', c.t, c.p, c.f, coalesce(c.w, 'false'));
  end loop;
end $do$;

drop trigger if exists live_i on public.email_messages; drop trigger if exists live_u on public.email_messages;
create trigger live_i after insert on public.email_messages referencing new table as new_t for each statement execute function public.live_mail();
create trigger live_u after update on public.email_messages referencing new table as new_t for each statement execute function public.live_mail();

drop trigger if exists live_i on public.notifications;
create trigger live_i after insert on public.notifications for each row execute function public.live_row();
drop trigger if exists live_u on public.email_outbox;
create trigger live_u after update on public.email_outbox for each row when (new.status in ('sent', 'failed') and old.status is distinct from new.status) execute function public.live_row();
drop trigger if exists live_i on public.chat_messages; drop trigger if exists live_u on public.chat_messages;
create trigger live_i after insert on public.chat_messages for each row execute function public.live_row();
create trigger live_u after update on public.chat_messages for each row execute function public.live_row();
drop trigger if exists live_i on public.chat_members; drop trigger if exists live_u on public.chat_members; drop trigger if exists live_d on public.chat_members;
create trigger live_i after insert on public.chat_members for each row execute function public.live_row();
create trigger live_u after update on public.chat_members for each row when (old.last_read_at is distinct from new.last_read_at or old.left_at is distinct from new.left_at) execute function public.live_row();
create trigger live_d after delete on public.chat_members for each row execute function public.live_row();
drop trigger if exists live_i on public.settings; drop trigger if exists live_u on public.settings; drop trigger if exists live_d on public.settings;
create trigger live_i after insert on public.settings for each row when (new.key in ('quote_layout', 'company', 'app_off', 'erp_access', 'privacy')) execute function public.live_row();
create trigger live_u after update on public.settings for each row when (new.key in ('quote_layout', 'company', 'app_off', 'erp_access', 'privacy') and old.value is distinct from new.value) execute function public.live_row();
create trigger live_d after delete on public.settings for each row when (old.key in ('quote_layout', 'company', 'app_off', 'erp_access', 'privacy')) execute function public.live_row();
-- (mail_last_sync and last_seen change every minute: not a change anybody has to see)
drop trigger if exists live_i on public.profiles; drop trigger if exists live_u on public.profiles; drop trigger if exists live_d on public.profiles;
create trigger live_i after insert on public.profiles for each row execute function public.live_row();
create trigger live_d after delete on public.profiles for each row execute function public.live_row();
create trigger live_u after update on public.profiles for each row when (
  (old.email, old.full_name, old.role, old.active, old.designation, old.team_id, old.avatar_at, old.anim_avatar, old.pages, old.categories, old.phone, old.whatsapp, old.birthday, old.location, old.about, old.reports_to, old.hod_id, old.joined_on, old.welcome_note, old.sig_intro, old.sig_sound, old.sig_note, old.sig_hl, old.sig_card, old.intro_at)
  is distinct from
  (new.email, new.full_name, new.role, new.active, new.designation, new.team_id, new.avatar_at, new.anim_avatar, new.pages, new.categories, new.phone, new.whatsapp, new.birthday, new.location, new.about, new.reports_to, new.hod_id, new.joined_on, new.welcome_note, new.sig_intro, new.sig_sound, new.sig_note, new.sig_hl, new.sig_card, new.intro_at)
) execute function public.live_row();
