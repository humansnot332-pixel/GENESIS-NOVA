-- 224 · company search was slow (about half a second, sometimes two): under the row rules the database may not use the name index,
-- so every search read all customers. The candidates (only their ids) are now looked up by a helper that uses the index; the rows
-- themselves are still read under the person's own rules, so nobody sees more than before. Same results, same order.
create or replace function public.search_lead_ids(p_q text, p_step integer) returns bigint[]
language plpgsql stable security definer set search_path to 'public', 'extensions' as $$
declare
  w text[] := public.search_words(p_q);
  nq text := public.norm_company(p_q);
  d text := case when coalesce(p_q, '') ~ '^[\d\s+()-]+$' then regexp_replace(p_q, '\D', '', 'g') else '' end;
  g text := upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g'));
  pat text[]; big text;
begin
  if auth.uid() is not null and not (public.is_active() and public.pool_ok()) then return '{}'; end if;
  pat := array(select '%' || replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') || '%' from unnest(w) x);
  if p_step = 1 then            -- the name, phone or GSTIN itself
    return array(
      select l.id from leads l where length(nq) >= 3 and public.norm_company(l.company) like '%' || nq || '%'
      union select l.id from leads l where cardinality(pat) > 0 and l.company ilike pat[1] and l.company ilike all (pat)
      union select l.id from leads l where length(d) >= 4 and (l.phone_norm like '%' || right(d, 10) || '%'
                                           or exists (select 1 from unnest(l.alt_phones) a where regexp_replace(a, '\D', '', 'g') like '%' || right(d, 10) || '%'))
      union select l.id from leads l where length(g) = 15 and upper(l.gstin) = g);
  elsif p_step = 2 then         -- the words anywhere: contact, city, area, email
    if cardinality(pat) = 0 then return '{}'; end if;
    return array(select l.id from leads l where lower(concat_ws(' ', l.company, l.contact_name, l.city, l.area, l.email, l.gstin)) like all (pat));
  end if;                       -- 3 · spelling mistakes
  big := (select x from unnest(w) x where length(x) >= 4 order by length(x) desc limit 1);
  if big is null or length(nq) < 5 then return '{}'; end if;
  perform similarity('a', 'a');
  perform set_config('pg_trgm.word_similarity_threshold', '0.5', true);
  return array(select l.id from leads l
                where big <% l.company
                  and (select bool_and(case when length(x) < 4 then lower(coalesce(l.company, '')) like '%' || x || '%'
                                            else word_similarity(x, lower(coalesce(l.company, ''))) >= 0.5 end) from unnest(w) x)
                limit 400);
end $$;
revoke all on function public.search_lead_ids(text, integer) from public, anon;
grant execute on function public.search_lead_ids(text, integer) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.search_leads(p_q text, p_limit integer DEFAULT 20, p_hidden boolean DEFAULT false)
 RETURNS TABLE(id bigint, company text, contact_name text, phone text, email text, address text, area text, city text, state text, gstin text, status text, owner_id uuid, category text, lock_until timestamp with time zone, rank real)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
#variable_conflict use_column
declare
  w text[] := public.search_words(p_q);
  nq text := public.norm_company(p_q);
  d text := case when coalesce(p_q, '') ~ '^[\d\s+()-]+$' then regexp_replace(p_q, '\D', '', 'g') else '' end;
  g text := upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g'));
  lim int := greatest(1, least(coalesce(p_limit, 20), 1000));
  pat text[]; ids bigint[]; fz bigint[] := '{}';
begin
  if cardinality(w) = 0 and length(d) < 4 then return; end if;
  pat := array(select '%' || replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') || '%' from unnest(w) x);
  ids := public.search_lead_ids(p_q, 1);
  -- a match on the name always ranks above one on the contact / city, so those are looked up only when the names don't fill the list
  if (select count(*) from (select 1 from leads l where l.id = any(ids) and (p_hidden or not l.hidden) limit lim) x) < lim then
    ids := array(select unnest(ids) union select unnest(public.search_lead_ids(p_q, 2)));
    if cardinality(ids) < lim then fz := public.search_lead_ids(p_q, 3); end if;
  end if;
  return query
  with c as (
    select l.*, public.norm_company(l.company) nc, lower(coalesce(l.company, '')) lc,
           lower(concat_ws(' ', l.company, l.contact_name, l.city, l.area, l.email, l.gstin)) hay
      from leads l
     where l.id = any(ids || fz) and (p_hidden or not l.hidden)
  ), s as (
    select c.*,
      (case
         when length(g) = 15 and upper(c.gstin) = g then 1000
         when c.nc = nq and nq <> '' then 950
         when nq <> '' and c.nc like nq || '%' then 850
         when length(nq) >= 3 and c.nc like '%' || nq || '%' then 700
         when cardinality(pat) > 0 and c.lc like all (pat) then 600
         when length(d) >= 4 and c.phone_norm like '%' || right(d, 10) || '%' then 580
         when cardinality(pat) > 0 and c.hay like all (pat) then 400
         when length(d) >= 4 then 380
         else 100 + 200 * (select avg(word_similarity(x, c.lc)) from unnest(w) x)
       end
       + case when c.owner_id = auth.uid() then 60 else 0 end
       + case when c.status::text in ('lost', 'junk') then -40 when c.status::text = 'won' then 25 else 10 end
       + case when coalesce(c.last_contacted, c.updated_at) > now() - interval '60 days' then 15 else 0 end
       - least(length(c.nc), 60) / 10.0)::real r
      from c
  )
  select s.id, s.company, s.contact_name, s.phone, s.email, s.address, s.area, s.city, s.state, s.gstin, s.status::text, s.owner_id, s.category, s.lock_until, s.r
    from s order by s.r desc, s.updated_at desc nulls last, s.id desc limit lim;
end $function$;
