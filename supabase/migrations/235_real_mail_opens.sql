-- =====================================================================
--  235 · "Mail opened" = the customer opened it
--   Before: every load of the invisible image counted, so the sender's own Outlook window, the Sent folder and
--   colleagues in the office were shown as "Customer ne mail khola" (and put a call follow-up on the lead).
--   Now each load is kept in ops_mail_hits with who made it, and only 'customer' counts:
--     own      = a network where the CRM is used by us (learned by heartbeat), or the mail's own draft window
--     machine  = loaded by Google / Apple servers on their own, nobody has read it yet
--     unsure   = cannot be told apart (sender's own Gmail, a staff phone on mobile data, a security check abroad)
--   A network we learn only later (new office IP in the morning) takes back what was counted from it.
-- =====================================================================
create table if not exists public.ops_own_nets (
  net text not null, user_id uuid not null references public.profiles(id) on delete cascade,
  dev text not null default 'pc' check (dev in ('pc', 'iphone', 'android')),
  first_at timestamptz not null default now(), last_at timestamptz not null default now(),
  primary key (net, user_id, dev));
create table if not exists public.ops_mail_hits (
  id bigint generated always as identity primary key,
  mail_id bigint not null references public.email_messages(id) on delete cascade,
  at timestamptz not null default now(), link int, how text, who text not null check (who in ('customer', 'own', 'machine', 'unsure')),
  net text, country text, ua text);
create index if not exists ops_mail_hits_mail on public.ops_mail_hits(mail_id, at);
create index if not exists ops_mail_hits_net on public.ops_mail_hits(net, at);
create table if not exists public.ops_mail_open_old (kind text not null, id bigint not null, row jsonb not null, at timestamptz not null default now());   -- what the old counting had said
alter table public.ops_own_nets enable row level security;
alter table public.ops_mail_hits enable row level security;
alter table public.ops_mail_open_old enable row level security;
revoke all on public.ops_own_nets, public.ops_mail_hits, public.ops_mail_open_old from public, anon, authenticated;

-- one address = one network (IPv6: the /64 of the office / home, the rest changes every day)
create or replace function public.mail_net(p_ip text) returns text language plpgsql immutable set search_path to 'public' as $$
declare a inet;
begin
  a := nullif(btrim(p_ip), '')::inet;
  return case when family(a) = 6 then host(network(set_masklen(a, 64))) else host(a) end;
exception when others then return null;
end $$;
-- the phone company's block around an address (phones get a new address all the time)
create or replace function public.mail_net_wide(p_net text) returns text language sql immutable set search_path to 'public' as $$
  select case when p_net like '%:%' then host(network(set_masklen(p_net::inet, 32))) else split_part(p_net, '.', 1) || '.' || split_part(p_net, '.', 2) end $$;
create or replace function public.mail_dev(p_ua text) returns text language sql immutable set search_path to 'public' as $$
  select case when p_ua ~* 'iphone|ipad' then 'iphone' when p_ua ~* 'android' then 'android' else 'pc' end $$;

create or replace function public.mail_hit_who(p_net text, p_ua text, p_country text, p_provider text, p_at timestamptz default now()) returns text
language sql stable security definer set search_path to 'public' as $$
  select case
    when p_net is null or coalesce(p_ua, '') = '' then 'unsure'
    when exists (select 1 from ops_own_nets n where n.net = p_net and n.last_at > p_at - interval '2 days' and n.first_at < p_at + interval '1 day') then 'own'
    when p_ua ~* 'GoogleImageProxy|ggpht\.com' then case when p_provider = 'gmail' then 'unsure' else 'customer' end   -- a mail sent from Gmail: the sender's own Gmail looks the same
    when p_ua ~* 'YahooMailProxy' then 'customer'
    when p_ua ~ 'Edge/12\.246 Mozilla/5\.0$' then 'machine'        -- Google fetches it before anyone opens the mail
    when btrim(p_ua) = 'Mozilla/5.0' then 'machine'                 -- Apple Mail Privacy: Apple loads it even if the mail is never opened
    when coalesce(p_country, 'IN') not in ('IN', 'XX') then 'unsure'  -- our customers are in India; from abroad it is mostly a mail security check
    when mail_dev(p_ua) <> 'pc' and exists (select 1 from ops_own_nets n where n.dev = mail_dev(p_ua) and n.last_at > p_at - interval '60 days'
           and mail_net_wide(n.net) = mail_net_wide(p_net)
           and not exists (select 1 from ops_own_nets w where w.net = n.net and w.dev = 'pc')) then 'unsure'   -- same phone type, same mobile network as one of us
    else 'customer' end $$;

-- the numbers on the mail always come from the kept loads (+ the read receipt)
create or replace function public.mail_open_recount(p_id bigint) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform set_config('crm.sys', 'on', true);
  with h as (select x.*, lag(x.at) over (partition by x.link is null order by x.at, x.id) prev from ops_mail_hits x where x.mail_id = p_id and x.who = 'customer'),
  s as (select count(*) filter (where link is null and (prev is null or at - prev > interval '30 minutes'))::int opens, count(link)::int clicks,
               min(at) a, max(at) z, (array_agg(how order by at, id))[1] how from h)
  update email_messages m set
    open_count = greatest(s.opens, (s.clicks > 0 or m.receipt_at is not null)::int), click_count = s.clicks,
    opened_at = least(s.a, m.receipt_at), last_open_at = greatest(s.z, m.receipt_at),
    open_via = case when s.a is null and m.receipt_at is null then null when s.a is null or m.receipt_at < s.a then 'receipt' else s.how end,
    open_notified_at = case when s.a is null and m.receipt_at is null then null else m.open_notified_at end
  from s where m.id = p_id and m.direction = 'out';
  perform set_config('crm.sys', 'off', true);
end $$;

-- called while one of us has the CRM open: this network is ours
create or replace function public.mail_own_seen(p_ip text, p_ua text) returns void language plpgsql security definer set search_path to 'public' as $$
declare n text := mail_net(p_ip); d text := mail_dev(p_ua); me uuid := auth.uid(); r record;
        c1 text := coalesce(current_setting('request.jwt.claims', true), ''); c2 text := coalesce(current_setting('request.jwt.claim.sub', true), '');
begin
  if n is null or me is null then return; end if;
  if exists (select 1 from ops_own_nets o where o.net = n and o.user_id = me and o.dev = d and o.last_at > now() - interval '10 minutes') then return; end if;
  insert into ops_own_nets(net, user_id, dev) values (n, me, d) on conflict (net, user_id, dev) do update set
    first_at = case when ops_own_nets.last_at < now() - interval '3 days' then now() else ops_own_nets.first_at end, last_at = now();
  for r in select h.mail_id, array_agg(h.id) ids, array_agg(h.at) ats from ops_mail_hits h
            where h.net = n and h.who in ('customer', 'unsure') and h.at > now() - interval '1 day' and coalesce(h.ua, '') !~* 'GoogleImageProxy|ggpht\.com|YahooMailProxy'
            group by h.mail_id loop
    update ops_mail_hits set who = 'own' where id = any(r.ids);
    perform mail_open_recount(r.mail_id);
    perform set_config('crm.sys', 'on', true);
    perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);      -- the CRM corrects itself: not a change made by this person
    delete from notifications where kind = 'mail_open' and ref_id = r.mail_id and created_at = any(r.ats);
    -- the "call now" follow-up that open had put on the lead becomes the normal one: next working day 11:00
    update leads l set next_follow_up = case when l.status in ('won', 'lost', 'junk') then null else
             ((d1 + case when extract(dow from d1) = 0 then 1 else 0 end) + time '11:00') at time zone 'Asia/Kolkata' end
      from email_messages m left join rfqs q on q.id = m.rfq_id, lateral (select (m.created_at at time zone 'Asia/Kolkata')::date + 1 d1) z
     where m.id = r.mail_id and l.id = coalesce(m.lead_id, q.lead_id) and l.next_follow_up = any(select t + interval '10 minutes' from unnest(r.ats) t);
    delete from activities a using email_messages m left join rfqs q on q.id = m.rfq_id
     where m.id = r.mail_id and a.lead_id = coalesce(m.lead_id, q.lead_id) and a.user_id is null and a.kind = 'system' and a.created_at = any(r.ats) and a.body like '👁 Customer ne mail khola:%';
    perform set_config('request.jwt.claims', c1, true); perform set_config('request.jwt.claim.sub', c2, true);
    perform set_config('crm.sys', 'off', true);
  end loop;
exception when others then return;      -- attendance (heartbeat) never waits for this
end $$;

create or replace function public.mail_open_record(p_id bigint, p_how text, p_click boolean default false, p_at timestamptz default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare m email_messages; c email_messages; rq rfqs; v_lead bigint; co text; rno text; label text; link text; first boolean; again boolean;
        at timestamptz := least(coalesce(p_at, now()), now()); inside boolean;
begin
  select * into m from email_messages where id = p_id and direction = 'out' for update;
  if not found then return; end if;
  first := m.opened_at is null;
  perform set_config('crm.sys', 'on', true);
  if p_how = 'receipt' then update email_messages set receipt_at = coalesce(receipt_at, at) where id = m.id; end if;
  perform mail_open_recount(m.id);
  select * into c from email_messages where id = m.id;
  if c.opened_at is null or not (first or p_click or c.open_count > m.open_count) then return; end if;     -- nothing new to tell
  again := first or m.open_notified_at is null or m.open_notified_at < now() - interval '6 hours';
  if not again then return; end if;
  perform set_config('crm.sys', 'on', true);
  update email_messages set open_notified_at = now() where id = m.id;
  select lower(split_part(m.counterpart, '@', 2)) = lower(split_part(p.email, '@', 2))
         and lower(split_part(p.email, '@', 2)) !~ '^(gmail|googlemail|yahoo|ymail|rediffmail|hotmail|outlook|live|msn|icloud|me|aol|proton|protonmail|zoho)\.'
    into inside from profiles p where p.id = m.user_id;
  if not coalesce(inside, false) then
    if m.rfq_id is not null then select * into rq from rfqs where id = m.rfq_id; end if;
    v_lead := coalesce(m.lead_id, rq.lead_id);
    select company into co from leads where id = v_lead;
    rno := case when rq.id is null then null when coalesce(rq.rfq_no, '') ~* '^rfq' then rq.rfq_no else 'RFQ ' || coalesce(rq.rfq_no, '#' || rq.id) end;
    label := case when rq.id is not null then rno || ' · ' || coalesce(rq.company, co, m.counterpart) else coalesce(co, m.counterpart) end;
    link := case when rq.id is not null then '#/rfqs/' || rq.id when v_lead is not null then '#/leads/' || v_lead else '#/inbox' end;
    perform notify(m.user_id, 'mail_open',
      case when p_click then '🔗 Mail ka link khola: ' else '👁 Mail khola: ' end || label,
      case when first then 'Pehli baar khola — abhi call karne ka sahi time hai!' else 'Dobara khola: ' || c.open_count || '×' end
        || coalesce(' · ' || nullif(m.subject, ''), ''),
      link, m.id);
    if v_lead is not null then
      perform set_config('request.jwt.claim.sub', '', true);
      perform set_config('request.jwt.claims', '', true);
      insert into activities(lead_id, user_id, kind, body)
      values (v_lead, null, 'system', '👁 Customer ne mail khola: '
        || case when rq.id is not null then rno || ' · ' else '' end
        || coalesce(nullif(m.subject, ''), '(no subject)'));
    end if;
  end if;
  perform set_config('crm.sys', 'off', true);
end $$;

drop function if exists public.mail_open_hit(text, integer, text);
create or replace function public.mail_open_hit(p_token text, p_link integer default null, p_client text default null, p_ip text default null, p_ua text default null, p_country text default null) returns text
language plpgsql security definer set search_path to 'public' as $$
declare m email_messages; url text; how text := coalesce(nullif(left(p_client, 30), ''), 'image'); n text := mail_net(p_ip); w text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,64}$' then return null; end if;
  select * into m from email_messages where track_token = p_token and direction = 'out' for update;
  if not found then return null; end if;
  if p_link is not null then
    if p_link between 1 and coalesce(cardinality(m.track_links), 0) then url := m.track_links[p_link]; else return null; end if;
  end if;
  if m.sent_state = 'draft' and m.said_no_at is not null then return url; end if;
  if random() < 0.005 then     -- addresses are not kept: 30 days, then only the count stays
    delete from ops_mail_hits where who <> 'customer' and at < now() - interval '30 days';
    update ops_mail_hits set net = null, ua = null, country = null where net is not null and at < now() - interval '30 days';
    delete from ops_own_nets where last_at < now() - interval '90 days';
  end if;
  if (select count(*) from ops_mail_hits where mail_id = m.id) >= 500 then return url; end if;

  w := mail_hit_who(n, p_ua, upper(p_country), m.provider);
  if w = 'customer' and m.sent_state = 'draft' and m.created_at > now() - interval '3 minutes' then
    -- the window the CRM has just opened (Outlook on another network than the browser): ours, and so is that network
    w := case when m.created_at > now() - interval '20 seconds' then 'own' else 'unsure' end;
    if w = 'own' and m.user_id is not null and coalesce(p_ua, '') !~* 'GoogleImageProxy|ggpht\.com|YahooMailProxy' then
      insert into ops_own_nets(net, user_id, dev) values (n, m.user_id, mail_dev(p_ua)) on conflict (net, user_id, dev) do update set last_at = now();
    end if;
  elsif w = 'customer' and p_link is not null and m.created_at > now() - interval '2 minutes' then w := 'machine';   -- a mail filter trying the links
  end if;
  insert into ops_mail_hits(mail_id, link, how, who, net, country, ua) values (m.id, p_link, how, w, n, left(p_country, 2), left(p_ua, 200));
  if m.first_hit_at is null then
    perform set_config('crm.sys', 'on', true);
    update email_messages set first_hit_at = now() where id = m.id;
    perform set_config('crm.sys', 'off', true);
  end if;
  if w = 'customer' then perform mail_open_record(m.id, how, p_link is not null, null); end if;
  return url;
end $$;

CREATE OR REPLACE FUNCTION public.heartbeat(p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_acc double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d date := (now() at time zone 'Asia/Kolkata')::date; l jsonb := public.att_cfg()->'loc'; on_ boolean; ip text; won text; r attendance;
begin
  if auth.uid() is null then return null; end if;
  update profiles set last_seen = now() where id = auth.uid();
  perform public.mail_own_seen(public.att_req_ip(), coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb->>'user-agent');   -- our own network: opening a mail from here is not the customer
  on_ := coalesce((l->>'on')::boolean, false);
  if (now() at time zone 'Asia/Kolkata')::time < public.att_day_opens() then
    select * into r from attendance where user_id = auth.uid() and day = d;
    return jsonb_build_object('loc', on_, 'gps', on_ and (l->>'lat') is not null, 'in_office', r.office_at is not null, 'out', r.punched_out_at, 'night', true);
  end if;
  ip := public.att_req_ip();
  won := case when on_ then public.att_here(ip, p_lat, p_lng, p_acc) end;
  insert into attendance(user_id, day, first_seen, last_seen, active_min, in_ip, office_at, office_how)
  values (auth.uid(), d, now(), now(), 0, ip, case when won is not null then now() end, won)
  on conflict (user_id, day) do update set
    active_min = attendance.active_min + case when attendance.punched_out_at is null and now() - attendance.last_seen <= interval '3 minutes'
                   then greatest(1, round(extract(epoch from now() - attendance.last_seen) / 60))::int else 0 end,
    last_seen = case when attendance.punched_out_at is null then now() else attendance.last_seen end,
    in_ip = coalesce(attendance.in_ip, excluded.in_ip),
    office_at = coalesce(attendance.office_at, excluded.office_at),
    office_how = coalesce(attendance.office_how, excluded.office_how)
  returning * into r;
  return jsonb_build_object('loc', on_, 'gps', on_ and (l->>'lat') is not null, 'in_office', r.office_at is not null, 'out', r.punched_out_at);
end $function$;

revoke all on function public.mail_net(text), public.mail_net_wide(text), public.mail_dev(text), public.mail_hit_who(text, text, text, text, timestamptz), public.mail_open_recount(bigint),
  public.mail_own_seen(text, text), public.mail_open_record(bigint, text, boolean, timestamptz), public.mail_open_hit(text, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.mail_open_hit(text, integer, text, text, text, text), public.mail_open_record(bigint, text, boolean, timestamptz), public.mail_open_recount(bigint) to service_role;

-- our networks so far, from the login list
insert into public.ops_own_nets(net, user_id, dev, first_at, last_at)
select mail_net(l.ip), l.user_id, mail_dev(l.ua), min(l.first_at), max(greatest(l.first_at, l.last_at)) from public.login_log l join public.profiles p on p.id = l.user_id
 where l.last_at > now() - interval '60 days' and mail_net(l.ip) is not null group by 1, 2, 3
on conflict (net, user_id, dev) do nothing;

-- the old counting cannot be proved: keep a copy, then only read receipts stay
do $$
declare r record;
begin
  if exists (select 1 from public.ops_mail_open_old) then return; end if;
  insert into public.ops_mail_open_old(kind, id, row)
    select 'mail', id, jsonb_build_object('open_count', open_count, 'click_count', click_count, 'opened_at', opened_at, 'last_open_at', last_open_at, 'open_via', open_via, 'receipt_at', receipt_at, 'sent_how', sent_how)
      from public.email_messages where direction = 'out' and (opened_at is not null or sent_how = 'opened')
    union all select 'activity', id, to_jsonb(a) from public.activities a where a.user_id is null and a.kind = 'system' and a.body like '👁 Customer ne mail khola:%'
    union all select 'notification', id, to_jsonb(n) from public.notifications n where n.kind = 'mail_open';
  perform set_config('crm.sys', 'on', true);
  update public.email_messages m set sent_how = case when coalesce(m.external_id, m.msg_id, '') <> '' then 'outlook' when exists (select 1 from public.email_messages i where i.reply_to = m.id) then 'reply' else 'old' end
   where m.direction = 'out' and m.sent_how = 'opened';
  for r in select id from public.ops_mail_open_old where kind = 'mail' loop perform public.mail_open_recount(r.id); end loop;
  perform set_config('crm.sys', 'on', true);
  delete from public.activities a using public.ops_mail_open_old o where o.kind = 'activity' and a.id = o.id;
  delete from public.notifications n using public.ops_mail_open_old o where o.kind = 'notification' and n.id = o.id;
  perform set_config('crm.sys', 'off', true);
end $$;
