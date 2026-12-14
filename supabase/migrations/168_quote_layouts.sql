-- =====================================================================
--  168 · Quotation PDF designs
--   quotations.layout: 'd' Signature (default for new ones) · 'f' Letterhead · 'a' Corporate · 'erp' the old ERP proposal.
--   Quotations made before this keep NULL = the old ERP layout (what the customer already got stays the same).
--   A revision keeps the design of the quotation it was made from.
--   quote_look(token): what the public quotation page needs to draw it — the design + the festival strip (167).
-- =====================================================================
alter table public.quotations add column if not exists layout text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'quotations_layout_chk') then
    alter table public.quotations add constraint quotations_layout_chk check (layout is null or layout in ('d', 'f', 'a', 'erp'));
  end if;
end $$;
alter table public.quotations alter column layout set default 'd';

create or replace function public.quote_layout_from_parent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.revision_of is not null then
    select q.layout into new.layout from public.quotations q where q.id = new.revision_of;
  end if;
  return new;
end $$;
drop trigger if exists quotes_layout_parent on public.quotations;
create trigger quotes_layout_parent before insert on public.quotations for each row execute function public.quote_layout_from_parent();

create or replace function public.quote_look(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q record; k text; d date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{20,40}$' then return null; end if;
  select layout, festive_off, coalesce(quote_date, created_at::date) as day into q from public.quotations where share_token = p_token;
  if not found then return null; end if;
  d := q.day;
  if not q.festive_off then k := public.fest_key(d); end if;
  return jsonb_build_object('layout', coalesce(q.layout, 'erp'),
    'fest', case when k is null then null else jsonb_build_object('key', k,
      'date', case when k = 'newyear' and extract(month from d) = 12 then (extract(year from d)::int + 1)::text || '-01-01' else d::text end) end);
end $$;
revoke all on function public.quote_look(text) from public;
grant execute on function public.quote_look(text) to anon, authenticated;
revoke all on function public.quote_layout_from_parent() from public, anon, authenticated;
