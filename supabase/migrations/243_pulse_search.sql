-- 243 · Fewer questions to the server, and a search that uses an index
--   A. search: the words of a lead (contact, city, area, email, GSTIN) and its phone numbers each get an index; before, every search
--      read all leads. The answers are the same.
--   B. pulse(): one question a minute per open CRM instead of five ("I'm here", is this session still open, my own profile / pages,
--      the access switches, who is online)
--   C. quote_tabs(): both tab counts of the Quotation page in one question
set local lock_timeout = '8s';

-- ---------------------------------------------------------------- A · search
-- the words a lead is searched by (company, contact, city, area, email, GSTIN) and its phone numbers, each as one text with an index
create or replace function public.lead_hay(p_company text, p_contact text, p_city text, p_area text, p_email text, p_gstin text) returns text language sql immutable parallel safe set search_path to '' as $f$
  select lower(concat_ws(' ', p_company, p_contact, p_city, p_area, p_email, p_gstin))
$f$;
create or replace function public.lead_tel(p_phone text, p_alt text[]) returns text language sql immutable parallel safe set search_path to '' as $f$
  select concat_ws(' ', p_phone, (select string_agg(regexp_replace(a, '\D', '', 'g'), ' ') from unnest(p_alt) a))
$f$;
revoke all on function public.lead_hay(text, text, text, text, text, text) from public, anon;
revoke all on function public.lead_tel(text, text[]) from public, anon;
grant execute on function public.lead_hay(text, text, text, text, text, text), public.lead_tel(text, text[]) to authenticated, service_role;
create index if not exists leads_hay_trgm on public.leads using gin (public.lead_hay(company, contact_name, city, area, email, gstin) extensions.gin_trgm_ops);
create index if not exists leads_tel_trgm on public.leads using gin (public.lead_tel(phone_norm, alt_phones) extensions.gin_trgm_ops);

create or replace function public.search_lead_ids(p_q text, p_step integer) returns bigint[] language plpgsql stable security definer set search_path to 'public', 'extensions' as $f$
declare
  w text[] := public.search_words(p_q);
  nq text := public.norm_company(p_q);
  d text := case when coalesce(p_q, '') ~ '^[\d\s+()-]+$' then regexp_replace(p_q, '\D', '', 'g') else '' end;
  g text := upper(regexp_replace(coalesce(p_q, ''), '[^0-9A-Za-z]', '', 'g'));
  pat text[]; big text; ids bigint[] := '{}';
begin
  if auth.uid() is not null and not (public.is_active() and public.pool_ok()) then return '{}'; end if;
  pat := array(select '%' || replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') || '%' from unnest(w) x);
  if p_step = 1 then            -- the name, phone or GSTIN itself (each its own question: only what can match is asked)
    if length(nq) >= 3 then ids := ids || array(select l.id from leads l where public.norm_company(l.company) like '%' || nq || '%'); end if;
    if cardinality(pat) > 0 then ids := ids || array(select l.id from leads l where l.company ilike pat[1] and l.company ilike all (pat)); end if;
    if length(d) >= 4 then ids := ids || array(select l.id from leads l where public.lead_tel(l.phone_norm, l.alt_phones) like '%' || right(d, 10) || '%'); end if;
    if length(g) = 15 then ids := ids || array(select l.id from leads l where upper(l.gstin) = g); end if;
    return array(select distinct x from unnest(ids) x);
  elsif p_step = 2 then         -- the words anywhere: contact, city, area, email
    if cardinality(pat) = 0 then return '{}'; end if;
    big := (select x from unnest(pat) x order by length(x) desc limit 1);
    if length(big) < 5 then     -- words of 1–2 letters: the index cannot help
      return array(select l.id from leads l where lower(concat_ws(' ', l.company, l.contact_name, l.city, l.area, l.email, l.gstin)) like all (pat));
    end if;
    return array(select l.id from leads l where public.lead_hay(l.company, l.contact_name, l.city, l.area, l.email, l.gstin) like big
                                            and public.lead_hay(l.company, l.contact_name, l.city, l.area, l.email, l.gstin) like all (pat));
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
end $f$;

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
  with c as materialized (      -- once per lead: the clean name is needed four times below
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

-- ---------------------------------------------------------------- B · the CRM's minute check
-- p_beat = false: only looking (the person came back to the tab), it does not count as a minute at work.
-- "me" = the same columns as ME_COLS in main.js. Runs with the person's own rights.
create or replace function public.pulse(p_lat double precision default null, p_lng double precision default null, p_acc double precision default null, p_beat boolean default true)
returns jsonb language plpgsql set search_path to 'public' as $f$
declare u uuid := auth.uid(); b jsonb;
begin
  if u is null or not public.session_alive() then return jsonb_build_object('alive', false); end if;
  if p_beat then
    begin b := public.heartbeat(p_lat, p_lng, p_acc); exception when others then raise warning 'pulse, heartbeat: %', sqlerrm; end;
  end if;
  return jsonb_build_object('alive', true, 'beat', b,
    'me', (select to_jsonb(x) from (select id, email, full_name, role, active, daily_target, categories, phone, designation, signature, sig_style, mail_provider, outlook_on, lang,
             last_seen, pages, mail_webapp, tour_done_at, team_id, whatsapp, birthday, location, about, avatar_at, anim_avatar, reports_to, hod_id, joined_on, welcome_note,
             sig_intro, sig_sound, sig_note, sig_hl, intro_at, sig_card from profiles where id = u) x),
    'acc', coalesce((select jsonb_agg(jsonb_build_object('key', s.key, 'value', s.value) order by s.key) from settings s where s.key in ('erp_access', 'privacy', 'app_off')), '[]'),
    'seen', coalesce((select jsonb_object_agg(p.id, p.last_seen) from profiles p where p.active and p.last_seen > now() - interval '10 minutes'), '{}'));
end $f$;
revoke all on function public.pulse(double precision, double precision, double precision, boolean) from public, anon;
grant execute on function public.pulse(double precision, double precision, double precision, boolean) to authenticated;

-- ---------------------------------------------------------------- C · the Quotation page's tab counts
create or replace function public.quote_tabs() returns jsonb language plpgsql stable set search_path to 'public' as $f$
begin
  return jsonb_build_object('ren', (select count(*) from quotations where ren_draft), 'pf', (select count(*) from proformas where status = 'draft'));
end $f$;
revoke all on function public.quote_tabs() from public, anon;
grant execute on function public.quote_tabs() to authenticated;
