-- Deleting a user stopped halfway: the leads went back to the pool, but the user stayed.
-- Three things blocked it: the lock history of leads / RFQs still wanted the person who was just deleted,
-- and two tables did not allow their person to disappear (settings.updated_by, rate_asks.created_by).
-- Now everything happens in one step: either all of it, or nothing.

alter table public.settings drop constraint if exists settings_updated_by_fkey;
alter table public.settings add constraint settings_updated_by_fkey foreign key (updated_by) references public.profiles(id) on delete set null;

alter table public.rate_asks alter column created_by drop not null;
alter table public.rate_asks drop constraint if exists rate_asks_created_by_fkey;
alter table public.rate_asks add constraint rate_asks_created_by_fkey foreign key (created_by) references public.profiles(id) on delete set null;

-- why = 'left': the person was deleted, so the lead / RFQ is free again
CREATE OR REPLACE FUNCTION public.log_lock_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare w text := nullif(current_setting('crm.lock_why', true), ''); r text := nullif(current_setting('crm.lock_reason', true), ''); f uuid;
begin
  if public.undoing() then w := 'undo'; end if;
  if tg_op = 'INSERT' then
    if new.owner_id is null then return null; end if;
    insert into lock_history(entity, entity_id, from_user, to_user, why, reason, by_user)
    values (tg_argv[0], new.id, null, new.owner_id,
            coalesce(w, case when auth.uid() = new.owner_id then 'created' else 'assign' end), r, auth.uid());
    return null;
  end if;
  if new.owner_id is not distinct from old.owner_id then return null; end if;
  select p.id into f from profiles p where p.id = old.owner_id;                 -- empty when this person is being deleted right now
  if f is null and old.owner_id is not null then w := 'left'; end if;
  insert into lock_history(entity, entity_id, from_user, to_user, why, reason, by_user)
  values (tg_argv[0], new.id, f, new.owner_id,
          coalesce(w, case when auth.uid() is null then case when new.owner_id is null then 'expire' else 'system' end
                           when new.owner_id is null then 'release'
                           when new.owner_id = auth.uid() then 'claim' else 'assign' end),
          r, auth.uid());
  return null;
end $function$;

-- a vendor can still send rates when the person who asked is gone (there is nobody to notify)
CREATE OR REPLACE FUNCTION public.rate_ask_reply(p_token text, p_rates jsonb, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rr record; keys text[]; clean jsonb := '{}'::jsonb; k text; v jsonb; n int := 0;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'This link is not valid'; end if;
  select x.*, a.items, a.expires_at, a.created_by, a.title, a.id aid into rr
    from rate_replies x join rate_asks a on a.id = x.ask_id where x.token = p_token for update of x;
  if not found then raise exception 'This link is not valid'; end if;
  if rr.expires_at < now() then raise exception 'This request has closed — please send the rates on WhatsApp'; end if;
  if rr.n_submit >= 20 then raise exception 'Too many changes — please send the rates on WhatsApp'; end if;
  if p_rates is null or jsonb_typeof(p_rates) <> 'object' then raise exception 'No rates'; end if;
  select array_agg(i->>'k') into keys from jsonb_array_elements(rr.items) i;
  for k, v in select * from jsonb_each(p_rates) loop
    continue when not (k = any(keys));
    if jsonb_typeof(v) = 'null' then clean := clean || jsonb_build_object(k, null);
    elsif jsonb_typeof(v) = 'number' and (v::text)::numeric > 0 and (v::text)::numeric < 10000000 then
      clean := clean || jsonb_build_object(k, round((v::text)::numeric, 2)); n := n + 1;
    end if;
  end loop;
  if clean = '{}'::jsonb then raise exception 'Please fill in at least one rate'; end if;
  update rate_replies set rates = clean, note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''), via = 'link',
         replied_at = now(), n_submit = n_submit + 1
   where id = rr.id;
  if rr.created_by is not null then
    insert into notifications (user_id, kind, title, body, link, ref_id)
    values (rr.created_by, 'rates', '📥 ' || rr.vendor_name || ' ne rate bheje', rr.title || ' · ' || n || ' rate', '#/pcbuild/' || rr.aid, rr.aid);
  end if;
  return jsonb_build_object('ok', true, 'n', n);
end $function$;
