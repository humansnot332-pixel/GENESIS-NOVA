-- =====================================================================
--  234 · CRM Inbox: only answers to mails the CRM sent
--   Before: any mail from a person or company we had once mailed came in as a "reply" (a customer's daily call report did).
--   Now each incoming mail carries reply_to = the CRM mail it answers (found by outlook-sync / mail-sync, _shared/replies.ts):
--     In-Reply-To / References header → same conversation → "RE:" + our subject from a person or company that mail went to.
--   · the "Replied" mark, the quotation's follow-up and "draft was sent" follow that link instead of guessing
--   · new tag "approved"; a bounce names the address that failed; a bounce or out-of-office is no longer "the customer replied"
--   · mails that are no answer are put in the archive (nothing is deleted) and taken out of the lead's reply count
-- =====================================================================
alter table public.email_messages add column if not exists reply_to bigint,       -- in: the CRM mail it answers (no foreign key: it stays an answer when that mail is removed)
  add column if not exists msg_id text;                                           -- out: Message-ID of our copy ('' = its copy is gone)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'email_messages_msg_id_check') then alter table public.email_messages add constraint email_messages_msg_id_check check (length(msg_id) <= 500); end if;
end $$;
alter table public.email_messages drop constraint if exists email_messages_intent_check;
alter table public.email_messages add constraint email_messages_intent_check check (intent = any (array['approved','interested','quote_request','not_interested','auto_reply','bounce','other']));
create index if not exists email_msgid_todo_idx on public.email_messages (user_id, created_at desc) where direction = 'out' and provider = 'outlook' and msg_id is null and external_id is not null;

-- the two new columns belong to the server
do $$ declare d text := pg_get_functiondef('public.guard_email()'::regprocedure); n text;
begin
  if d like '%new.reply_to%' then return; end if;
  n := replace(d, 'new.quote_gone := null;', 'new.quote_gone := null; new.reply_to := null; new.msg_id := null;');
  n := replace(n, 'new.first_hit_at, new.quote_gone)', 'new.first_hit_at, new.quote_gone, new.reply_to, new.msg_id)');
  n := replace(n, 'old.first_hit_at, old.quote_gone)', 'old.first_hit_at, old.quote_gone, old.reply_to, old.msg_id)');
  if (length(n) - length(replace(n, 'reply_to', ''))) / 8 <> 3 then raise exception 'guard_email: not as expected'; end if;
  execute n;
end $$;

-- which quotation a mail is about: an answer → the quotation of the mail it answers, first of all
create or replace function public.mail_quote(m email_messages) returns bigint language sql stable security definer set search_path to 'public' as $function$
  select coalesce(
    (select q.id from quotations q where q.id = m.quote_id),
    (select e.quote_id from email_messages e where m.reply_to is not null and e.id = m.reply_to),
    (select e.quote_id from email_messages e where e.quote_id is not null and e.thread_id = m.thread_id and e.id <> m.id and e.direction = 'out' and e.sent_state = 'sent'
      order by e.created_at desc limit 1),
    (select e.quote_id from email_messages e where e.quote_id is not null and e.lead_id = m.lead_id and e.id <> m.id and e.direction = 'out' and e.sent_state = 'sent'
        and e.created_at <= m.created_at and e.created_at > m.created_at - interval '120 days'
        and length(mail_subj_key(m.subject)) >= 4 and length(mail_subj_key(e.subject)) >= 4
        and (starts_with(mail_subj_key(e.subject), mail_subj_key(m.subject)) or starts_with(mail_subj_key(m.subject), mail_subj_key(e.subject)))
      order by e.created_at desc limit 1))
$function$;

-- an answer proves that its own mail was sent (known exactly now); the bounce says which address
do $$ declare d text := pg_get_functiondef('public.after_email()'::regprocedure); n text;
begin
  if d like '%new.reply_to%' then return; end if;
  n := replace(d, $a$     where sent_state = 'draft' and id = ($a$, $b$     where sent_state = 'draft' and id = coalesce(new.reply_to, ($b$);
  n := replace(n, 'order by m.created_at desc, m.id desc limit 1);', 'order by m.created_at desc, m.id desc limit 1));');
  n := replace(n, $a$'Email address galat ya band ho sakta hai — lead ka email check karo. ' || coalesce(new.subject, '')$a$,
    $b$case when new.snippet like 'Not delivered to: %' then substr(new.snippet, 19) || ' — ' else '' end || 'Email address galat ya band ho sakta hai — lead ka email check karo. ' || coalesce(new.subject, '')$b$);
  if n not like '%coalesce(new.reply_to, (%' or n not like '%limit 1));%' or n not like '%Not delivered to%' then raise exception 'after_email: not as expected'; end if;
  execute n;
end $$;

-- automatic follow-up: only a person's answer stops it. The quotation's own address bounced → no second mail to it, call instead
do $$ declare d text := pg_get_functiondef('public.auto_followup_run()'::regprocedure); n text;
begin
  if d like '%Not delivered to%' then return; end if;
  n := replace(d, $a$where e.direction = 'in' and e.created_at > r.sent_at$a$, $b$where e.direction = 'in' and e.reply_to is not null and coalesce(e.intent, 'other') not in ('auto_reply', 'bounce') and e.created_at > r.sent_at$b$);
  n := replace(n, $a$if (cfg->>'mode') is distinct from 'review' then$a$,
    $b$if (cfg->>'mode') is distinct from 'review' and not exists (select 1 from email_messages b where b.direction = 'in' and b.intent = 'bounce' and b.created_at > r.sent_at
         and b.snippet like 'Not delivered to: %' and position(lower(coalesce(to_addr, '-')) in b.snippet) > 0) then$b$);
  if n not like '%Not delivered to%' or n not like '%e.reply_to is not null and coalesce(e.intent%' then raise exception 'auto_followup_run: not as expected'; end if;
  execute n;
end $$;

-- reports: a reply = an answer to a CRM mail; the day summary also sees an answer we sent to two people at once
do $$ declare f text; d text; n text;
begin
  foreach f in array array['public.email_report(integer)', 'public.email_report_range(date,date)', 'public.day_summary(date,bigint)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if d like '%e.reply_to is not null%' then continue; end if;
    n := replace(replace(d, 'e.direction = ''in'' and coalesce(e.intent', 'e.direction = ''in'' and e.reply_to is not null and coalesce(e.intent'),
                 'e.direction = ''in'' and not e.archived and coalesce(e.intent', 'e.direction = ''in'' and e.reply_to is not null and not e.archived and coalesce(e.intent');
    n := replace(n, 'o.counterpart = e.counterpart and o.created_at > e.created_at', 'position(e.counterpart in o.counterpart) > 0 and o.created_at > e.created_at');
    if n = d then raise exception '%: not as expected', f; end if;
    execute n;
  end loop;
end $$;

-- a read receipt finds its mail also when spaces or signs in the subject changed on the way
do $$ declare f text; d text; n text;
begin
  foreach f in array array['public.mail_receipt(text,text,timestamptz)', 'public.mail_receipt_as(uuid,text,text,timestamptz)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if d like '%mail_subj_key%' then continue; end if;
    n := replace(d, $a$and lower(trim(coalesce(subject, ''))) = s$a$, $b$and (lower(trim(coalesce(subject, ''))) = s or (length(mail_subj_key(s)) >= 4 and mail_subj_key(subject) = mail_subj_key(s)))$b$);
    if n = d then raise exception '%: not as expected', f; end if;
    execute n;
  end loop;
end $$;

-- the number on "Inbox" = what the Inbox list shows as unread (an out-of-office never counts)
do $$ declare f text; d text; n text;
begin
  foreach f in array array['public.badge_counts()', 'public.dashboard_stats()'] loop
    d := pg_get_functiondef(f::regprocedure);
    if d like '%is distinct from ''auto_reply''%' then continue; end if;
    n := replace(replace(d, 'not e.is_read and not e.archived)', 'not e.is_read and not e.archived and e.intent is distinct from ''auto_reply'')'), 'and not is_read and not archived)', 'and not is_read and not archived and intent is distinct from ''auto_reply'')');
    if n = d then raise exception '%: not as expected', f; end if;
    execute n;
  end loop;
end $$;

-- ---- what is here already: find the mail each one answers, by the same rule ----
do $$ declare r record; o bigint; v_no bigint[] := '{}'; v_free constant text := '^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|rediffmail|icloud|me|aol|proton|protonmail|zoho|zohomail)\.';
begin
  for r in select * from email_messages where direction = 'in' and reply_to is null order by id loop
    select e.id into o from email_messages e where e.direction = 'out' and e.user_id = r.user_id and r.thread_id is not null and e.thread_id = r.thread_id and e.created_at <= r.created_at + interval '1 minute'
     order by (e.sent_state = 'sent') desc, e.created_at desc limit 1;
    if o is null and r.subject ~* '^\s*(re|fw|fwd|aw|automatic reply|undeliverable)\s*:' and mail_subj_key(r.subject) <> '' then
      select e.id into o from email_messages e where e.direction = 'out' and e.user_id = r.user_id and e.created_at <= r.created_at + interval '1 minute' and mail_subj_key(e.subject) = mail_subj_key(r.subject)
         and (r.intent = 'bounce' or position(r.counterpart in concat_ws(',', e.counterpart, e.cc)) > 0
              or (split_part(r.counterpart, '@', 2) !~ v_free and position('@' || split_part(r.counterpart, '@', 2) in concat_ws(',', e.counterpart, e.cc)) > 0))
       order by e.created_at desc limit 1;
    end if;
    if o is not null then update email_messages set reply_to = o where id = r.id; else v_no := v_no || r.id; end if;
  end loop;
  -- no answer to anything → archive, and out of the lead's reply count
  for r in select * from email_messages where id = any(v_no) and not archived loop
    update email_messages set archived = true, is_read = true where id = r.id;
    if r.lead_id is not null and coalesce(r.intent, 'other') not in ('auto_reply', 'bounce') then
      update leads set reply_count = greatest(reply_count - 1, 0),
        last_reply_at = case when last_reply_at = r.created_at then (select max(e.created_at) from email_messages e where e.lead_id = r.lead_id and e.direction = 'in' and e.reply_to is not null and coalesce(e.intent, 'other') not in ('auto_reply', 'bounce')) else last_reply_at end
       where id = r.lead_id;
    end if;
  end loop;
end $$;
