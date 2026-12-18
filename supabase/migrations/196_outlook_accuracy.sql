-- 196 · Mail accuracy + Outlook watch
--  1) A bounce ("Undeliverable…") or an out-of-office auto-reply is not a customer reply:
--     no reply_count / last_reply_at on the lead, no "📩 Reply" bell.
--     Bounce → "⚠️ Mail nahi pahuncha" activity + bell (the email address may be wrong).
--     Auto-reply → a quiet "🤖 Auto reply" activity only.
--  2) outlook_sync_watch(): the Outlook server sync stopping silently (client secret expired / Microsoft sign-in
--     broken — the function then writes no per-person status) now raises a Watchtower alert. Every 5 min.
create or replace function public.after_email()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare v_co text; v_kind text;
begin
  if public.undoing() then return coalesce(new, old); end if;
  if new.direction = 'out' and new.sent_state = 'draft' then return new; end if;
  if new.direction = 'in' then
    update email_messages set sent_state = 'sent', sent_how = 'reply'
     where direction = 'out' and sent_state = 'draft' and user_id = new.user_id and created_at <= new.created_at
       and ((new.lead_id is not null and lead_id = new.lead_id) or position(new.counterpart in counterpart) > 0);
  end if;
  if new.direction = 'out' then
    if new.lead_id is not null then
      update leads set last_emailed_at = new.created_at, email_count = email_count + 1,
        last_contacted = greatest(coalesce(last_contacted, new.created_at), new.created_at)
        where id = new.lead_id;
      insert into activities(lead_id, user_id, kind, body)
        values (new.lead_id, new.user_id, 'email', '✉️ Email bheja → ' || new.counterpart || coalesce(' · ' || new.subject, ''));
    end if;
    if new.rfq_id is not null then update rfqs set last_emailed_at = new.created_at where id = new.rfq_id; end if;
    return new;
  end if;
  -- ---- incoming ----
  select company into v_co from leads where id = new.lead_id;
  v_kind := case when new.intent = 'bounce' then 'bounce' when new.intent = 'auto_reply' then 'auto' else 'reply' end;
  if v_kind = 'bounce' then
    if new.lead_id is not null then
      insert into activities(lead_id, user_id, kind, outcome, body)
        values (new.lead_id, new.user_id, 'email', 'bounce', left('⚠️ Mail nahi pahuncha (bounce) — email address check karo · ' || coalesce(new.subject, ''), 4000));
    end if;
    perform notify(new.user_id, 'bounce', '⚠️ Mail nahi pahuncha: ' || coalesce(v_co, new.counterpart_name, new.counterpart),
      'Email address galat ya band ho sakta hai — lead ka email check karo. ' || coalesce(new.subject, ''), '#/inbox/' || new.id, new.id);
  elsif v_kind = 'auto' then
    if new.lead_id is not null then
      insert into activities(lead_id, user_id, kind, outcome, body)
        values (new.lead_id, new.user_id, 'email', 'auto_reply', left('🤖 Auto reply (out of office): ' || coalesce(new.subject, '(no subject)'), 4000));
    end if;
  else
    if new.lead_id is not null then
      update leads set reply_count = reply_count + 1, last_reply_at = new.created_at where id = new.lead_id;
      insert into activities(lead_id, user_id, kind, outcome, body)
        values (new.lead_id, new.user_id, 'email', 'reply', '📩 Reply aaya: ' || coalesce(new.subject, '(no subject)'));
    end if;
    perform notify(new.user_id, 'reply', '📩 Reply: ' || coalesce(v_co, new.counterpart_name, new.counterpart),
      coalesce(new.subject, '') || case when new.intent is not null and new.intent <> 'other' then ' · ' || new.intent else '' end,
      '#/inbox/' || new.id, new.id);
  end if;
  return new;
end $function$;

-- the one bounce already counted as a reply (8 Dec): undo its reply count, reword its activity + bell
do $$
declare e record;
begin
  for e in select id, lead_id, subject from email_messages where direction = 'in' and intent in ('bounce', 'auto_reply') loop
    if e.lead_id is not null then
      update leads l set reply_count = greatest(0, l.reply_count - 1),
        last_reply_at = (select max(created_at) from email_messages m where m.lead_id = l.id and m.direction = 'in' and coalesce(m.intent, 'other') not in ('bounce', 'auto_reply'))
       where l.id = e.lead_id and exists (select 1 from activities a where a.lead_id = e.lead_id and a.outcome = 'reply' and a.body = '📩 Reply aaya: ' || coalesce(e.subject, '(no subject)'));
      update activities set outcome = 'bounce', body = left('⚠️ Mail nahi pahuncha (bounce) — email address check karo · ' || coalesce(e.subject, ''), 4000)
       where id = (select min(id) from activities a where a.lead_id = e.lead_id and a.outcome = 'reply' and a.body = '📩 Reply aaya: ' || coalesce(e.subject, '(no subject)'));
    end if;
    update notifications set kind = 'bounce', title = left('⚠️ Mail nahi pahuncha: ' || substr(title, length('📩 Reply: ') + 1), 200)
     where link = '#/inbox/' || e.id and kind = 'reply';
  end loop;
end $$;

-- 2 · Outlook server sync stopped?
create or replace function public.outlook_sync_watch() returns void
 language plpgsql security definer set search_path to 'public' as $function$
declare v_late text; v_n int;
begin
  if coalesce((select (value->>'server')::boolean from settings where key = 'outlook'), false) is not true
     or not exists (select 1 from vault.secrets where name = 'ms_client_secret') then
    perform ops_clear('outlook:stale'); return;
  end if;
  -- people whose mailbox the server should read (a Gmail / free address is skipped by the function and alerted on its own)
  select count(*), string_agg(coalesce(p.full_name, 'user') || ' (' || coalesce(to_char(s.run_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'kabhi nahi') || ')', ', ')
    into v_n, v_late
    from profiles p left join outlook_sync_state s on s.user_id = p.id
   where p.active and p.outlook_on and coalesce(split_part(lower(p.email), '@', 2), '') not in
         ('gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'rediffmail.com', 'icloud.com')
     and coalesce(s.run_at, '-infinity') < now() - interval '10 minutes';
  if v_n > 0 then
    perform ops_note('outlook:stale', 'import', 'high', 'Outlook sync ruka hua hai — ' || v_n || ' mailbox',
      'Last read (IST): ' || v_late, 'job · outlook-sync',
      'Customer replies CRM mein nahi aa rahe. Company settings → Outlook → "Test" dabao: error wahi dikhega. Sabse aam wajah: Entra app ka client secret expire ho gaya — naya secret banao aur daalo.',
      v_n, 1, true);
  else
    perform ops_clear('outlook:stale');
  end if;
end $function$;
revoke all on function public.outlook_sync_watch() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'crm-outlook-watch') then perform cron.unschedule('crm-outlook-watch'); end if;
  perform cron.schedule('crm-outlook-watch', '*/5 * * * *', 'select public.outlook_sync_watch();');
end $$;
