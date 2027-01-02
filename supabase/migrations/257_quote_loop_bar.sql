-- 257 · The quotation itself shows that its mail can be continued ("loop"), not only the mail window.
--   quote_family  a quotation, what it was revised from and all its revisions: one matter (also R2 of R1 of …)
--   quote_loop    the ONE mail to go on in, for the quotation window. Runs with the caller's own rights (RLS): nobody learns of a mail they can't see.
--                 reply → the customer's newest answer about this quotation (mine first) · sent → my own mail with it, not answered yet
--                 other → the customer's newest mail about something else, last 30 days, in my mailbox
create or replace function public.quote_family(p_ids bigint[]) returns bigint[]
language sql stable set search_path to 'public' as $f$
  with recursive up as (
    select q.id, q.revision_of, 0 as d from quotations q where q.id = any(p_ids[1:20])
    union select q.id, q.revision_of, u.d + 1 from quotations q join up u on q.id = u.revision_of where u.d < 20),
  down as (
    select u.id, 0 as d from up u
    union select q.id, w.d + 1 from quotations q join down w on q.revision_of = w.id where w.d < 20)
  select coalesce(array_agg(distinct id), '{}') from down
$f$;
revoke all on function public.quote_family(bigint[]) from public, anon;
grant execute on function public.quote_family(bigint[]) to authenticated, service_role;

create or replace function public.quote_loop(p_id bigint) returns jsonb
language plpgsql stable set search_path to 'public' as $f$
declare me uuid := auth.uid(); v_lead bigint; fam bigint[]; outs bigint[]; ths text[]; dom text; r jsonb;
begin
  select lead_id into v_lead from quotations where id = p_id;
  if not found or me is null then return null; end if;
  fam := quote_family(array[p_id]);
  select array_agg(e.id), array_agg(distinct e.thread_id) filter (where e.user_id = me) into outs, ths from email_messages e
   where e.direction = 'out' and e.provider = 'outlook' and e.sent_state = 'sent' and (e.quote_id = any(fam) or e.quote_ids && fam);
  select lower(split_part(email, '@', 2)) into dom from profiles where id = me;

  if outs is not null then
    select jsonb_build_object('kind', 'reply', 'id', e.id, 'user_id', e.user_id, 'who', coalesce(nullif(e.counterpart_name, ''), e.counterpart), 'subject', e.subject, 'text', left(e.snippet, 200), 'at', e.created_at)
      into r from email_messages e
     where e.direction = 'in' and e.provider = 'outlook' and (e.reply_to = any(outs) or (e.user_id = me and e.thread_id = any(ths)))
       and e.external_id is not null and e.created_at > now() - interval '120 days' and coalesce(e.intent, '') not in ('bounce', 'auto_reply')
       and split_part(e.counterpart, '@', 2) is distinct from dom and not exists (select 1 from profiles p where lower(p.email) = e.counterpart)
     order by (e.user_id = me) desc, e.created_at desc limit 1;
    if r is not null then return r; end if;
    select jsonb_build_object('kind', 'sent', 'id', e.id, 'user_id', e.user_id, 'who', e.counterpart, 'subject', e.subject, 'at', e.created_at)
      into r from email_messages e
     where e.id = any(outs) and e.user_id = me and e.external_id is not null and e.created_at > now() - interval '120 days' order by e.created_at desc limit 1;
    if r is not null then return r; end if;
  end if;
  if v_lead is null then return null; end if;
  select jsonb_build_object('kind', 'other', 'id', e.id, 'user_id', e.user_id, 'who', coalesce(nullif(e.counterpart_name, ''), e.counterpart), 'subject', e.subject, 'text', left(e.snippet, 200), 'at', e.created_at)
    into r from email_messages e
   where e.lead_id = v_lead and e.direction = 'in' and e.provider = 'outlook' and e.user_id = me and e.external_id is not null and e.thread_id is not null
     and e.created_at > now() - interval '30 days' and coalesce(e.intent, '') not in ('bounce', 'auto_reply')
     and split_part(e.counterpart, '@', 2) is distinct from dom and not exists (select 1 from profiles p where lower(p.email) = e.counterpart)
   order by e.created_at desc limit 1;
  return r;
end $f$;
revoke all on function public.quote_loop(bigint) from public, anon;
grant execute on function public.quote_loop(bigint) to authenticated;
