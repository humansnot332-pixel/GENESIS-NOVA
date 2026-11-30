-- =====================================================================
--  113 · Tally (TallyPrime) → CRM, through the "Genesis Tally Connector" on the office PC
--   The connector is tiny on purpose: it asks Tally (localhost:9000) four fixed XML questions and
--   sends the raw answers here. All the understanding happens in this file:
--     companies → which companies are open in Tally
--     ledgers   → Sundry Debtors (name, GSTIN, phone, email, closing balance) → matched to leads
--                 (GSTIN first, then the company name); each lead gets its Tally outstanding
--     sales     → sales vouchers of the last ~13 months → CRM invoices (source 'tally'), linked to the lead
--     bills     → bill-wise pending amounts → what's paid on each Tally invoice becomes one
--                 "Tally" payment row → payment reminders stop by themselves
--   Security: the connector has one long random key (only its SHA-256 is stored here); tally_push
--   is the only thing it can call; Tally itself is never reachable from the internet.
-- =====================================================================
create table if not exists public.tally_connector (
  id         smallint primary key default 1 check (id = 1),
  key_hash   text,
  key_hint   text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz,
  last_seen  timestamptz,
  last_agent text,
  companies  text[] not null default '{}'
);
alter table public.tally_connector enable row level security;          -- no policies: only through the functions below
revoke all on public.tally_connector from anon, authenticated;

create table if not exists public.tally_ledgers (
  company     text not null,
  name        text not null,
  parent      text,
  gstin       text,
  phone       text,
  email       text,
  outstanding numeric(16,2) not null default 0,
  lead_id     bigint references public.leads(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (company, name)
);
alter table public.tally_ledgers enable row level security;
drop policy if exists tled_select on public.tally_ledgers;
create policy tled_select on public.tally_ledgers for select to authenticated using ((select public.is_manager()));
grant select on public.tally_ledgers to authenticated;
revoke all on public.tally_ledgers from anon;

create table if not exists public.tally_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  company text,
  kind    text not null,
  counts  jsonb not null default '{}'::jsonb,
  error   text
);
create index if not exists tally_log_at_idx on public.tally_log(at desc);
alter table public.tally_log enable row level security;
drop policy if exists tlog_select on public.tally_log;
create policy tlog_select on public.tally_log for select to authenticated using ((select public.is_manager()));
grant select on public.tally_log to authenticated;
revoke all on public.tally_log from anon;

alter table public.invoices add column if not exists tally_guid text;
alter table public.invoices add column if not exists tally_company text;
alter table public.invoices add column if not exists tally_vno text;          -- Tally's own bill number (invoice_no can get the company added)
update public.invoices set tally_vno = invoice_no where tally_guid is not null and tally_vno is null;
create unique index if not exists invoices_tally_guid_uniq on public.invoices(tally_guid) where tally_guid is not null;
alter table public.leads add column if not exists tally_outstanding numeric(16,2);
alter table public.leads add column if not exists tally_outstanding_at timestamptz;

insert into public.settings(key, value, updated_at)
values ('tally', '{"flows":{"sales":true,"bills":true,"ledgers":true}}', now()) on conflict (key) do nothing;

-- ---------------------------------------------------------------- helpers
-- Tally writes control characters (&#4; …) that XML doesn't allow
create or replace function public.tally_xml(p text) returns xml
language sql immutable as $$
  select xmlparse(document regexp_replace(regexp_replace(coalesce(p, '<ENVELOPE/>'),
           '&#(x0*[0-8bBcCeEfF]|x0*1[0-9a-fA-F]|0*[0-8]|0*1[124-9]|0*2[0-9]|0*3[01]);', '', 'g'),
           '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g'))
$$;
create or replace function public.tally_txt(x xml, p text) returns text
language sql immutable as $$
  select nullif(btrim((xpath(p, x))[1]::text), '')
$$;
create or replace function public.tally_num(p text) returns numeric
language sql immutable as $$
  select case when p ~ '-?[0-9][0-9,]*(\.[0-9]+)?' then replace(substring(p from '-?[0-9][0-9,]*(?:\.[0-9]+)?'), ',', '')::numeric end
$$;
create or replace function public.tally_date(p text) returns date
language sql immutable as $$
  select case when p ~ '^\d{8}$' then to_date(p, 'YYYYMMDD') when p ~ '^\d{1,2}-[A-Za-z]{3}-\d{2,4}$' then to_date(p, 'DD-Mon-YY') end
$$;
-- the CRM lead a Tally party is: same GSTIN, else the same company name
create or replace function public.tally_lead_for(p_name text, p_gstin text) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select id from leads where p_gstin is not null and length(p_gstin) = 15 and upper(gstin) = upper(p_gstin) order by (status = 'won') desc, id limit 1),
    (select id from leads where length(norm_company(p_name)) >= 3 and norm_company(company) = norm_company(p_name) order by (status = 'won') desc, id limit 1))
$$;
revoke all on function public.tally_xml(text), public.tally_txt(xml, text), public.tally_num(text), public.tally_date(text), public.tally_lead_for(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- the connector calls this (anon key + its own key)
create or replace function public.tally_push(p_key text, p_company text, p_kind text, p_xml text, p_agent text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
-- set-based (XMLTABLE) so a year of bills fits inside the API's few-second limit
declare
  conn tally_connector; flows jsonb := coalesce((select value->'flows' from settings where key = 'tally'), '{}'::jsonb);
  x xml; co text := left(btrim(coalesce(p_company, '')), 120); res jsonb := '{}'::jsonb;
  c1 int := 0; c2 int := 0; c3 int := 0; un text[]; r record; no text;
begin
  select * into conn from tally_connector where id = 1;
  if conn.key_hash is null or p_key is null or encode(digest(p_key, 'sha256'), 'hex') <> conn.key_hash then
    raise exception 'Tally connector key galat hai' using errcode = '28000';
  end if;
  if length(coalesce(p_xml, '')) > 25000000 then raise exception 'Tally ka jawab bahut bada hai'; end if;
  update tally_connector set last_seen = now(), last_agent = left(p_agent, 60) where id = 1;
  perform set_config('crm.sys', 'on', true);
  begin
    x := tally_xml(p_xml);
  exception when others then
    insert into tally_log(company, kind, error) values (co, p_kind, 'XML padh nahi paye: ' || left(sqlerrm, 200));
    return jsonb_build_object('ok', false, 'error', 'bad xml');
  end;

  if p_kind = 'companies' then
    update tally_connector set companies = coalesce(array(select distinct btrim(v::text) from unnest(xpath('//COMPANY/@NAME | //COMPANY/NAME/text()', x)) v
                                                  where btrim(v::text) <> '' order by 1), '{}') where id = 1;
    res := jsonb_build_object('companies', (select companies from tally_connector where id = 1));

  elsif p_kind = 'ledgers' and coalesce((flows->>'ledgers')::boolean, true) then
    drop table if exists _tl;
    create temp table _tl on commit drop as
    select distinct on (nm) nm, nullif(btrim(parent), '') parent,
           case when upper(btrim(gst)) ~ '^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$' then upper(btrim(gst)) end gstin,
           nullif(btrim(coalesce(nullif(btrim(mob), ''), ph)), '') phone, nullif(btrim(em), '') email,
           greatest(-coalesce(tally_num(cb), 0), 0) outstanding, null::bigint lead_id
      from (select nullif(btrim(coalesce(nullif(btrim(a), ''), e)), '') nm, parent, coalesce(nullif(btrim(g1), ''), g2) gst, mob, ph, em, cb
              from xmltable('//LEDGER' passing x columns a text path '@NAME', e text path 'NAME[1]', parent text path 'PARENT[1]',
                            g1 text path 'PARTYGSTIN[1]', g2 text path '(.//GSTIN)[1]', mob text path 'LEDGERMOBILE[1]', ph text path 'LEDGERPHONE[1]',
                            em text path 'EMAIL[1]', cb text path 'CLOSINGBALANCE[1]')) t
     where nm is not null order by nm;
    -- the CRM lead: kept from before (incl. hand links) → same GSTIN → same company name; won leads first
    update _tl t set lead_id = l.lead_id from tally_ledgers l where l.company = co and l.name = t.nm and l.lead_id is not null;
    update _tl t set lead_id = m.id from (select distinct on (upper(gstin)) upper(gstin) g, id from leads where gstin is not null order by upper(gstin), (status = 'won') desc, id) m
     where t.lead_id is null and t.gstin is not null and m.g = t.gstin;
    update _tl t set lead_id = m.id from (select distinct on (norm_company(company)) norm_company(company) k, id from leads
                                          where norm_company(company) in (select norm_company(nm) from _tl where lead_id is null)
                                          order by norm_company(company), (status = 'won') desc, id) m
     where t.lead_id is null and length(m.k) >= 3 and m.k = norm_company(t.nm);
    insert into tally_ledgers(company, name, parent, gstin, phone, email, outstanding, lead_id, updated_at)
    select co, nm, parent, gstin, phone, email, outstanding, lead_id, now() from _tl
    on conflict (company, name) do update set parent = excluded.parent, gstin = coalesce(excluded.gstin, tally_ledgers.gstin), phone = excluded.phone,
      email = excluded.email, outstanding = excluded.outstanding, lead_id = coalesce(excluded.lead_id, tally_ledgers.lead_id), updated_at = now()
      where (tally_ledgers.parent, tally_ledgers.gstin, tally_ledgers.phone, tally_ledgers.email, tally_ledgers.outstanding, tally_ledgers.lead_id)
            is distinct from (excluded.parent, coalesce(excluded.gstin, tally_ledgers.gstin), excluded.phone, excluded.email, excluded.outstanding, coalesce(excluded.lead_id, tally_ledgers.lead_id));
    -- each matched lead: what it owes across all companies; leads that dropped out go back to nothing
    update leads l set tally_outstanding = s.o, tally_outstanding_at = now(), gstin = coalesce(l.gstin, s.g)
      from (select lead_id, sum(outstanding) o, max(gstin) g from tally_ledgers where lead_id is not null group by lead_id) s
     where l.id = s.lead_id and (l.tally_outstanding is distinct from s.o or (l.gstin is null and s.g is not null));
    update leads l set tally_outstanding = null, tally_outstanding_at = now()
     where l.tally_outstanding is not null and not exists (select 1 from tally_ledgers t where t.lead_id = l.id);
    select count(*), count(lead_id), count(*) - count(lead_id) into c1, c2, c3 from _tl;
    un := array(select nm from _tl where lead_id is null and outstanding > 0 order by outstanding desc limit 30);
    res := jsonb_build_object('ledgers', c1, 'matched', c2, 'unmatched', c3, 'unmatched_owing', to_jsonb(un));

  elsif p_kind = 'sales' and coalesce((flows->>'sales')::boolean, true) then
    -- the bill amount = the party ledger's line; else the voucher amount; else the biggest line
    drop table if exists _tv;
    create temp table _tv on commit drop as
    with v as (
      select nullif(btrim(guid), '') g, nullif(btrim(vno), '') vno, tally_date(btrim(d)) vd, nullif(btrim(par), '') par,
             lower(btrim(coalesce(canc, ''))) canc, lower(btrim(coalesce(opt, ''))) opt, tally_num(vamt) vamt, lines
        from xmltable('//VOUCHER' passing x columns guid text path 'GUID[1]', vno text path 'VOUCHERNUMBER[1]', d text path 'DATE[1]',
                      par text path 'PARTYLEDGERNAME[1]', canc text path 'ISCANCELLED[1]', opt text path 'ISOPTIONAL[1]', vamt text path 'AMOUNT[1]',
                      lines xml path 'LEDGERENTRIES.LIST | ALLLEDGERENTRIES.LIST'))
    select distinct on (g) g, vno, vd, par, coalesce(
             (select abs(tally_num(am)) from xmltable('/r/*' passing xmlelement(name r, v.lines) columns ln text path 'LEDGERNAME[1]', am text path 'AMOUNT[1]') e
               where btrim(e.ln) = v.par and tally_num(am) is not null limit 1),
             abs(v.vamt),
             (select max(abs(tally_num(am))) from xmltable('/r/*' passing xmlelement(name r, v.lines) columns am text path 'AMOUNT[1]') e), 0) amt,
             null::bigint lid, null::bigint inv_id
      from v where g is not null and vno is not null and vd is not null and canc <> 'yes' and opt <> 'yes'
     order by g;
    analyze _tv;
    -- the CRM lead per party (once per party, not per bill)
    update _tv t set lid = l.lead_id from tally_ledgers l where l.company = co and l.name = t.par and l.lead_id is not null;
    update _tv t set lid = m.id from (select distinct on (norm_company(company)) norm_company(company) k, id from leads
                                      where norm_company(company) in (select norm_company(par) from _tv where lid is null and par is not null)
                                      order by norm_company(company), (status = 'won') desc, id) m
     where t.lid is null and length(m.k) >= 3 and m.k = norm_company(t.par);
    update _tv t set inv_id = i.id from invoices i where i.tally_guid = t.g;
    -- typed in the CRM by hand earlier with the Tally number → take that one over
    update _tv t set inv_id = i.id from invoices i where t.inv_id is null and i.tally_guid is null and i.source = 'tally' and i.invoice_no = t.vno;
    update invoices i set invoice_no = case when i.tally_vno is distinct from t.vno and i.invoice_no <> t.vno and not exists (select 1 from invoices z where z.invoice_no = t.vno) then t.vno else i.invoice_no end, tally_vno = t.vno,
           invoice_date = t.vd, amount = t.amt, subtotal = case when i.tax_total = 0 then t.amt else i.subtotal end,
           lead_id = coalesce(i.lead_id, t.lid), to_party = case when i.to_party = '{}'::jsonb or i.to_party is null then jsonb_build_object('name', t.par) else i.to_party end,
           tally_guid = t.g, tally_company = co, owner_id = coalesce(i.owner_id, (select owner_id from leads where id = t.lid))
      from _tv t
     where i.id = t.inv_id and (i.amount is distinct from t.amt or i.tally_vno is distinct from t.vno or i.invoice_date is distinct from t.vd
                                or i.tally_guid is distinct from t.g or (i.lead_id is null and t.lid is not null));
    get diagnostics c2 = row_count;
    -- new bills; a number already used in the CRM (or by another Tally company) gets the company added
    insert into invoices(invoice_no, tally_vno, source, lead_id, invoice_date, to_party, subtotal, tax_total, amount, owner_id, tally_guid, tally_company, notes)
    select t.vno, t.vno, 'tally', t.lid, t.vd, jsonb_build_object('name', t.par), t.amt, 0, t.amt, (select owner_id from leads where id = t.lid), t.g, co, 'Tally se aaya'
      from _tv t
     where t.inv_id is null and not exists (select 1 from invoices i where i.invoice_no = t.vno)
       and t.vno in (select u.vno from _tv u where u.inv_id is null group by u.vno having count(*) = 1)
    on conflict do nothing;
    get diagnostics c1 = row_count;
    for r in select t.* from _tv t where t.inv_id is null and not exists (select 1 from invoices i where i.tally_guid = t.g) loop
      no := r.vno || ' · ' || left(co, 24);
      if exists (select 1 from invoices where invoice_no = no) then no := no || ' · ' || right(r.g, 6); end if;
      insert into invoices(invoice_no, tally_vno, source, lead_id, invoice_date, to_party, subtotal, tax_total, amount, owner_id, tally_guid, tally_company, notes)
      values (no, r.vno, 'tally', r.lid, r.vd, jsonb_build_object('name', r.par), r.amt, 0, r.amt, (select owner_id from leads where id = r.lid), r.g, co, 'Tally se aaya')
      on conflict do nothing;
      if found then c1 := c1 + 1; end if;
    end loop;
    select count(*) filter (where lid is null) into c3 from _tv;
    res := jsonb_build_object('vouchers', (select count(*) from _tv), 'new', c1, 'updated', c2, 'no_lead', c3);

  elsif p_kind = 'bills' and coalesce((flows->>'bills')::boolean, true) then
    drop table if exists _tb;
    create temp table _tb on commit drop as
    select distinct on (name) name, party, pending, credit from (
      select nullif(btrim(coalesce(nullif(btrim(a), ''), e)), '') name, nullif(btrim(p), '') party,
             greatest(-coalesce(tally_num(cb), 0), 0) pending, tally_num(substring(coalesce(cr, '') from '(\d+)\s*Day'))::int credit
        from xmltable('//BILL' passing x columns a text path '@NAME', e text path 'NAME[1]', p text path 'PARENT[1]',
                      cb text path 'CLOSINGBALANCE[1]', cr text path 'BILLCREDITPERIOD[1]')) b
     where name is not null order by name, pending desc;
    if not exists (select 1 from _tb) then
      insert into tally_log(company, kind, counts, error) values (co, 'bills', '{}'::jsonb, 'Tally ne koi pending bill nahi bheja — bill-wise details band ho sakte hain, isliye payments nahi chhede');
      return jsonb_build_object('ok', true, 'skipped', 'no bills');
    end if;
    drop table if exists _tj;
    create temp table _tj on commit drop as
    select i.id, i.amount, i.invoice_date, b.credit,
           greatest(least(i.amount - coalesce(b.pending, 0), i.amount)          -- not in Tally's pending list = fully paid
                    - coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id and coalesce(p.reference, '') <> 'TALLY'), 0), 0) paid,
           coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id and p.reference = 'TALLY'), 0) cur
      from invoices i left join _tb b on b.name = coalesce(i.tally_vno, i.invoice_no)
     where i.source = 'tally' and i.tally_company = co and not i.cancelled;
    update invoices i set due_date = j.invoice_date + j.credit from _tj j
     where i.id = j.id and j.credit is not null and i.due_date is distinct from j.invoice_date + j.credit;
    delete from payments p using _tj j where p.invoice_id = j.id and p.reference = 'TALLY' and j.paid <> j.cur;
    insert into payments(invoice_id, amount, paid_on, mode, reference, notes, created_by)
    select id, paid, (now() at time zone 'Asia/Kolkata')::date, 'Other', 'TALLY', 'Tally ke hisaab se paid (auto)', null
      from _tj where paid <> cur and paid > 0;
    get diagnostics c1 = row_count;
    select count(*) into c2 from _tj where paid <> cur;
    res := jsonb_build_object('bills', (select count(*) from _tb), 'changed', c2, 'paid_rows', c1);
  else
    res := jsonb_build_object('skipped', p_kind);
  end if;

  insert into tally_log(company, kind, counts) values (co, p_kind, res);
  if random() < 0.05 then delete from tally_log where at < now() - interval '60 days'; end if;
  return jsonb_build_object('ok', true) || res;
end $$;
revoke all on function public.tally_push(text, text, text, text, text) from public;
grant execute on function public.tally_push(text, text, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------- the CRM side (Admins)
create or replace function public.tally_new_key() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare k text;
begin
  if not public.is_admin() then raise exception 'Sirf Admin'; end if;
  k := 'gxt_' || encode(gen_random_bytes(24), 'hex');
  insert into tally_connector(id, key_hash, key_hint, created_by, created_at) values (1, encode(digest(k, 'sha256'), 'hex'), right(k, 4), auth.uid(), now())
  on conflict (id) do update set key_hash = excluded.key_hash, key_hint = excluded.key_hint, created_by = excluded.created_by, created_at = excluded.created_at;
  return k;
end $$;
revoke all on function public.tally_new_key() from public, anon;
grant execute on function public.tally_new_key() to authenticated;

create or replace function public.tally_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not public.is_manager() then null else jsonb_build_object(
    'set_up', (select key_hash is not null from tally_connector where id = 1),
    'key_hint', (select key_hint from tally_connector where id = 1),
    'key_at', (select created_at from tally_connector where id = 1),
    'last_seen', (select last_seen from tally_connector where id = 1),
    'agent', (select last_agent from tally_connector where id = 1),
    'companies', coalesce((select to_jsonb(companies) from tally_connector where id = 1), '[]'::jsonb),
    'invoices', (select count(*) from invoices where source = 'tally' and tally_guid is not null),
    'due', (select coalesce(sum(b.balance), 0) from invoice_balances b join invoices i on i.id = b.id where i.tally_guid is not null and not i.cancelled),
    'ledgers', (select count(*) from tally_ledgers), 'matched', (select count(*) from tally_ledgers where lead_id is not null),
    'unmatched', coalesce((select jsonb_agg(jsonb_build_object('company', company, 'name', name, 'gstin', gstin, 'outstanding', outstanding) order by outstanding desc)
                           from (select * from tally_ledgers where lead_id is null order by outstanding desc limit 25) u), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.at desc) from (select * from tally_log order by at desc limit 15) l), '[]'::jsonb)) end
$$;
revoke all on function public.tally_status() from public, anon;
grant execute on function public.tally_status() to authenticated;

-- an Admin ties an unmatched Tally party to a CRM lead by hand (next sync keeps it)
create or replace function public.tally_link(p_company text, p_name text, p_lead bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sirf Admin'; end if;
  update tally_ledgers set lead_id = p_lead where company = p_company and name = p_name;
  update invoices set lead_id = p_lead, owner_id = coalesce(owner_id, (select owner_id from leads where id = p_lead))
   where source = 'tally' and tally_company = p_company and lead_id is null and to_party->>'name' = p_name;
  perform set_config('crm.sys', 'on', true);
  update leads set tally_outstanding = (select sum(outstanding) from tally_ledgers where lead_id = p_lead), tally_outstanding_at = now() where id = p_lead;
  return jsonb_build_object('ok', found);
end $$;
revoke all on function public.tally_link(text, text, bigint) from public, anon;
grant execute on function public.tally_link(text, text, bigint) to authenticated;
