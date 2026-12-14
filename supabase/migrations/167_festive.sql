-- =====================================================================
--  167 · Festival themes
--   From 5 days before a festival to 2 days after, the email banner gets subtle corner decorations
--   (fest/<key>.png) and the quotation a thin festive strip on top. Same rule as fest.js → festOn().
--   settings "festive" = { on, off: [keys], dates: { holi, ganpati, diwali } } — Admin edits it
--   (the lunar festivals move every year). quotations.festive_off = "Is baar plain rakho".
-- =====================================================================
alter table public.quotations add column if not exists festive_off boolean not null default false;

insert into public.settings (key, value)
values ('festive', '{"on": true, "off": [], "dates": {"holi": "2027-03-22", "ganpati": "2027-09-04", "diwali": "2027-10-29"}}'::jsonb)
on conflict (key) do nothing;

-- the festival whose window holds p_day (closest wins; on a tie the coming one) — null when none / switched off
create or replace function public.fest_key(p_day date) returns text
language sql stable security definer set search_path = '' as $$
  with cfg as (select coalesce((select value from public.settings where key = 'festive'), '{}'::jsonb) as v),
  f as (
    select x.k, make_date(y, x.m, x.d) as d
      from (values ('christmas', 12, 25), ('newyear', 1, 1), ('sankranti', 1, 14), ('republic', 1, 26), ('independence', 8, 15)) x(k, m, d),
           generate_series(extract(year from p_day)::int - 1, extract(year from p_day)::int + 1) y
    union all
    select e.key, e.value::date
      from cfg, jsonb_each_text(case when jsonb_typeof(cfg.v->'dates') = 'object' then cfg.v->'dates' else '{}'::jsonb end) e
     where e.key in ('holi', 'ganpati', 'diwali') and e.value ~ '^\d{4}-\d{2}-\d{2}$')
  select f.k from f, cfg
   where coalesce(cfg.v->>'on', 'true') <> 'false'
     and not (case when jsonb_typeof(cfg.v->'off') = 'array' then cfg.v->'off' else '[]'::jsonb end) ? f.k
     and p_day between f.d - 5 and f.d + 2
   order by abs(p_day - f.d) * 2 + (f.d < p_day)::int
   limit 1
$$;

-- the public quotation page asks which strip to draw (the quotation's own date decides, so the PDF and the link agree)
create or replace function public.quote_festive(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q record; k text; d date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,40}$' then return null; end if;
  select festive_off, coalesce(quote_date, created_at::date) as day into q from public.quotations where share_token = p_token;
  if not found or q.festive_off then return null; end if;
  d := q.day; k := public.fest_key(d);
  if k is null then return null; end if;
  -- New Year wears the year it greets (a quotation of 29 Dec greets the coming year)
  return jsonb_build_object('key', k, 'date', case when k = 'newyear' and extract(month from d) = 12 then (extract(year from d)::int + 1)::text || '-01-01' else d::text end);
end $$;

revoke all on function public.fest_key(date) from public, anon;
grant execute on function public.fest_key(date) to authenticated;
revoke all on function public.quote_festive(text) from public;
grant execute on function public.quote_festive(text) to anon, authenticated;
