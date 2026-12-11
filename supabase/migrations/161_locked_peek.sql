-- 161 · Privacy "own data only" ON: an employee can still see that a lead is locked by someone else
-- (company, city, category, who holds it, till when) and ask for it with request_access.
-- Contacts, phone, email, notes, calls and history stay hidden. Admin / Manager (sees_all) and
-- people who already see every lead get an empty list: nothing is hidden from them.
create or replace function public.locked_peek(p_q text default null, p_id bigint default null, p_limit int default 20)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w text[]; v_people uuid[] := public.my_people(); v_cats text[] := public.my_cats();
begin
  if not public.is_active() then raise exception 'Permission denied'; end if;
  if (select public.sees_all()) or not (select public.scoped()) then return '[]'::jsonb; end if;
  w := array(select replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_')
               from regexp_split_to_table(lower(btrim(coalesce(p_q, ''))), '\s+') x where x <> '' limit 8);
  return coalesce((select jsonb_agg(to_jsonb(z)) from (
    select l.id, l.company, l.city, l.category, l.owner_id, l.lock_until, l.locked_at
      from leads l
     where l.owner_id is not null and not l.hidden
       and (l.lock_until is null or l.lock_until > now())
       and not (l.owner_id = any(v_people))
       and (v_cats is null or l.category is null or l.category = any(v_cats))
       and (p_id is null or l.id = p_id)
       and (p_id is not null or cardinality(w) = 0
            or (lower(coalesce(l.company, '')) || ' ' || lower(coalesce(l.city, ''))) like all (select '%' || x || '%' from unnest(w) x))
     order by l.locked_at desc nulls last, l.id desc
     limit greatest(1, least(coalesce(p_limit, 20), 50))) z), '[]'::jsonb);
end $$;
revoke all on function public.locked_peek(text, bigint, int) from public, anon;
grant execute on function public.locked_peek(text, bigint, int) to authenticated;
