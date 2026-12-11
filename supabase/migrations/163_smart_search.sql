-- 163 · Smart lead search (v234) — one search for every company box in the app
-- * words in any order, punctuation / "&" / "Pvt Ltd" don't matter:
--     "narayan associates" finds "ARCHITECT NARAYAN & ASSOCIATES PVT LTD"
-- * small typos forgiven ("narayn asociates") through trigram similarity
-- * best match first: exact name → name starts with it → name contains it → all words in the name
--   → words in contact / city / email → typo match; then my own leads, open leads, recently worked
-- * security invoker: RLS on leads decides what each person sees, exactly as before.
-- search_leads_unseen() only says HOW MANY matches sit outside the caller's view and in which category
-- (no names, no contacts), so "not found" can explain itself ("1 match in Design software — not your team's").

create or replace function public.search_words(p_q text) returns text[]
language sql immutable set search_path = public as $$
  with w as (
    select btrim(x, '.') x from regexp_split_to_table(lower(coalesce(p_q, '')), '[^a-z0-9@.]+') x where length(btrim(x, '.')) > 0
  ), k as (
    select x from w
     where x not in ('m', 's', 'ms', 'm/s', 'messrs', 'the', 'and', 'of', 'pvt', 'private', 'ltd', 'limited', 'llp', 'inc', 'co', 'company', 'corp', 'corporation')
  )
  -- only stop words typed ("the co") → keep them, else nothing would be searched
  select coalesce(nullif(array(select x from k limit 8), '{}'), array(select x from w limit 8))
$$;

create or replace function public.search_leads(p_q text, p_limit int default 20, p_hidden boolean default false)
returns table (id bigint, company text, contact_name text, phone text, email text, address text, area text, city text, state text,
               gstin text, status text, owner_id uuid, category text, lock_until timestamptz, rank real)
language plpgsql stable security invoker set search_path = public, extensions as $$
#variable_conflict use_column
declare
  w text[] := public.search_words(p_q);
  nq text := public.norm_company(p_q);
  -- a phone number only when the box holds just a number ("98200 12345", "+91-98200…")
  d text := case when coalesce(p_q, '') ~ '^[\d\s+()-]+$' then regexp_replace(p_q, '\D', '', 'g') else '' end;
  g text := upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g'));
  lim int := greatest(1, least(coalesce(p_limit, 20), 1000));
  pat text[]; ids bigint[]; fz bigint[] := '{}';
begin
  if cardinality(w) = 0 and length(d) < 4 then return; end if;
  pat := array(select '%' || replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') || '%' from unnest(w) x);
  -- 1 · sure matches, each part on its own so the trigram indexes are used
  ids := array(
    select l.id from leads l where length(nq) >= 3 and public.norm_company(l.company) like '%' || nq || '%'
    union select l.id from leads l where cardinality(pat) > 0 and l.company ilike pat[1] and l.company ilike all (pat)
    union select l.id from leads l where cardinality(pat) > 0 and lower(concat_ws(' ', l.company, l.contact_name, l.city, l.area, l.email, l.gstin)) like all (pat)
    union select l.id from leads l where length(d) >= 4 and (l.phone_norm like '%' || right(d, 10) || '%'
                                         or exists (select 1 from unnest(l.alt_phones) a where regexp_replace(a, '\D', '', 'g') like '%' || right(d, 10) || '%'))
    union select l.id from leads l where length(g) = 15 and upper(l.gstin) = g);
  -- 2 · few sure matches → forgive typos: every 4+ letter word close to a word of the name, short words as typed
  if cardinality(ids) < lim and length(nq) >= 5 and cardinality(w) > 0 and exists (select 1 from unnest(w) x where length(x) >= 4) then
    perform similarity('a', 'a');                                         -- loads pg_trgm so its setting exists
    perform set_config('pg_trgm.word_similarity_threshold', '0.5', true);  -- the <% index test at 0.5 ("assosiates" still finds "associates")
    fz := array(select l.id from leads l
                 where (select x from unnest(w) x where length(x) >= 4 order by length(x) desc limit 1) <% l.company
                   and (select bool_and(case when length(x) < 4 then lower(coalesce(l.company, '')) like '%' || x || '%'
                                             else word_similarity(x, lower(coalesce(l.company, ''))) >= 0.5 end) from unnest(w) x)
                   and not (l.id = any(ids))
                 limit 200);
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
end $$;

-- how many matches the caller can NOT see, per category (no names) — "not found" explains itself
create or replace function public.search_leads_unseen(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  w text[] := public.search_words(p_q);
  nq text := public.norm_company(p_q);
  pat text[];
  v_people uuid[] := public.my_people(); v_cats text[] := public.my_cats();
begin
  if not public.is_active() then raise exception 'Permission denied'; end if;
  if (select public.sees_all()) or not (select public.scoped()) or (length(nq) < 3 and cardinality(w) = 0) then return '[]'::jsonb; end if;
  pat := array(select '%' || replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') || '%' from unnest(w) x);
  return coalesce((select jsonb_agg(jsonb_build_object('category', coalesce(z.category, '—'), 'n', z.n, 'locked', z.locked) order by z.n desc) from (
    select l.category, count(*) n, count(*) filter (where l.owner_id is not null) locked
      from leads l
     where not l.hidden
       and ((length(nq) >= 3 and public.norm_company(l.company) like '%' || nq || '%')
            or (cardinality(pat) > 0 and lower(coalesce(l.company, '')) like all (pat)))
       -- not visible under leads_select (scoped user): someone else's lead, or a free lead outside my categories
       and not coalesce(l.owner_id = any(v_people), false)
       and not (l.owner_id is null and (v_cats is null or l.category is null or l.category = any(v_cats)))
     group by l.category) z), '[]'::jsonb);
end $$;

revoke all on function public.search_words(text) from public, anon;
revoke all on function public.search_leads(text, int, boolean) from public, anon;
revoke all on function public.search_leads_unseen(text) from public, anon;
grant execute on function public.search_words(text) to authenticated;
grant execute on function public.search_leads(text, int, boolean) to authenticated;
grant execute on function public.search_leads_unseen(text) to authenticated;
