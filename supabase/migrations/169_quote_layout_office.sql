-- =====================================================================
--  169 · The quotation PDF design is one choice for the whole office
--   Admin picks it (settings "quote_layout" = { layout: 'd' | 'f' | 'a' | 'erp' }); every quotation's PDF /
--   print uses it. quotations.layout (168) is no longer read.
-- =====================================================================
insert into public.settings (key, value) values ('quote_layout', '{"layout": "d"}'::jsonb)
on conflict (key) do nothing;

create or replace function public.quote_look(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q record; k text; d date; v text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,40}$' then return null; end if;
  select festive_off, coalesce(quote_date, created_at::date) as day into q from public.quotations where share_token = p_token;
  if not found then return null; end if;
  select value->>'layout' into v from public.settings where key = 'quote_layout';
  if v is null or v not in ('d', 'f', 'a', 'erp') then v := 'd'; end if;
  d := q.day;
  if not q.festive_off then k := public.fest_key(d); end if;
  return jsonb_build_object('layout', v,
    'fest', case when k is null then null else jsonb_build_object('key', k,
      'date', case when k = 'newyear' and extract(month from d) = 12 then (extract(year from d)::int + 1)::text || '-01-01' else d::text end) end);
end $$;
revoke all on function public.quote_look(text) from public;
grant execute on function public.quote_look(text) to anon, authenticated;
