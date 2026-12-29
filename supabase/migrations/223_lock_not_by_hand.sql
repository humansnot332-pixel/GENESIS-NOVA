-- 223 · a sales person could stretch their own 3-day lock (to any date) by sending lock_until straight to the database.
-- The guard only refused a SHORTER lock. A longer one sent by hand is now ignored; Claim, activities, follow-ups and Won work as before.
CREATE OR REPLACE FUNCTION public.guard_lead()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- a linked record was deleted: the database itself empties the link (ON DELETE SET NULL)
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 and public.fk_null_ok(tg_relid, to_jsonb(old), to_jsonb(new)) then return new; end if;
  new.updated_at := now();
  -- a longer lock comes only from Claim, a call / mail / note, a follow-up date or "Won" — never from the value a person sends in
  if tg_op = 'UPDATE' and new.lock_until is distinct from old.lock_until and (old.lock_until is null or new.lock_until > old.lock_until)
     and auth.uid() is not null and not public.sys_on() and not public.undoing() and not public.is_manager() then
    new.lock_until := old.lock_until;
  end if;
  if new.owner_id is not null and new.next_follow_up is not null
     and new.next_follow_up + interval '1 day' > coalesce(new.lock_until, '-infinity') then
    new.lock_until := new.next_follow_up + interval '1 day';
  end if;
  if new.status = 'won' and new.owner_id is not null then new.lock_until := 'infinity'; end if;
  if auth.uid() is null or public.sys_on() or public.is_manager() then
    if tg_op = 'INSERT' and new.owner_id is not null and new.lock_until is null then
      new.locked_at := now();
      new.lock_until := now() + make_interval(days => coalesce((select (value->>'lead_days')::int from settings where key = 'locks'), 3));
    end if;
    if tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id then
      new.locked_at := case when new.owner_id is null then null else now() end;
      if new.owner_id is null then new.lock_until := null;
      elsif new.lock_until is null or new.lock_until < now() then
        new.lock_until := now() + make_interval(days => coalesce((select (value->>'lead_days')::int from settings where key = 'locks'), 3));
      end if;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
    new.created_by := auth.uid();
    new.locked_at := now();
    new.lock_until := now() + make_interval(days => coalesce((select (value->>'lead_days')::int from settings where key = 'locks'), 3));
    new.source := case when new.source in ('manual','import') then new.source else 'manual' end;
    new.import_batch := null;
    return new;
  end if;
  if new.owner_id is distinct from old.owner_id or new.lock_until < old.lock_until
     or new.locked_at is distinct from old.locked_at then
    raise exception 'Lock badalne ke liye Claim / Release button use karo';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.guard_rfq()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 and public.fk_null_ok(tg_relid, to_jsonb(old), to_jsonb(new)) then return new; end if;
  if public.undoing() then return coalesce(new, old); end if;
  new.updated_at := now();
  -- a longer lock comes only from Claim, a call / mail / note, a follow-up date or "Won" — never from the value a person sends in
  if tg_op = 'UPDATE' and new.lock_until is distinct from old.lock_until and (old.lock_until is null or new.lock_until > old.lock_until)
     and auth.uid() is not null and not public.sys_on() and not public.undoing() and not public.is_manager() then
    new.lock_until := old.lock_until;
  end if;
  if new.status = 'won' and new.owner_id is not null then new.lock_until := 'infinity'; end if;
  if auth.uid() is null or public.sys_on() or public.is_manager() then
    if tg_op = 'UPDATE' and auth.uid() is not null and not public.sys_on() and auth.uid() = old.owner_id then
      new.touched_at := now();
    end if;
    if tg_op = 'UPDATE' and new.owner_id is distinct from old.owner_id then
      new.locked_at := case when new.owner_id is null then null else now() end;
      if new.owner_id is null then new.lock_until := null;
      elsif new.lock_until is null or new.lock_until < now() then
        new.lock_until := now() + make_interval(days => coalesce((select (value->>'rfq_days')::int from settings where key = 'locks'), 2));
      end if;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
    new.locked_at := now();
    new.lock_until := now() + make_interval(days => coalesce((select (value->>'rfq_days')::int from settings where key = 'locks'), 2));
    return new;
  end if;
  if new.owner_id is distinct from old.owner_id or new.lock_until < old.lock_until
     or new.locked_at is distinct from old.locked_at or new.touched_at is distinct from old.touched_at then
    raise exception 'Lock badalne ke liye Claim / Release button use karo';
  end if;
  if auth.uid() = old.owner_id then new.touched_at := now(); end if;
  return new;
end $function$;
