-- 210: a proforma for a part of an AMC (1 / 3 / 6 … months of a yearly contract). The sent quotation stays locked as it is;
-- the proforma keeps its own period in proformas.amc (null = the quotation's own). Lines and prices still come from the quotation;
-- what is asked now is pay_amount (209).
alter table public.proformas add column if not exists amc jsonb;
drop function if exists public.proforma_make(bigint, integer[], bigint, date, numeric, timestamptz);
create or replace function public.proforma_make(p_quote bigint, p_pick integer[], p_email bigint default null,
                                                p_date date default null, p_pay numeric default null, p_mail_at timestamptz default null,
                                                p_amc_months int default null, p_amc_start date default null)
returns proformas
language plpgsql
security definer
set search_path to 'public'
as $function$
declare q quotations; inc jsonb; sel jsonb := '[]'::jsonb; i int; it jsonb; qty numeric; pr numeric; tx numeric;
        sub numeric := 0; tax numeric := 0; grand numeric; pi proformas; v_date date; v_pay numeric; v_mail timestamptz; v_amc jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('proforma_make:' || p_quote));
  if auth.uid() is null or not public.is_active() then raise exception 'Permission denied'; end if;
  select * into q from quotations where id = p_quote;
  if not found then raise exception 'Quotation nahi mili'; end if;
  if not (public.is_manager() or q.owner_id = auth.uid()
          or exists (select 1 from leads l where l.id = q.lead_id and l.owner_id = auth.uid())) then
    raise exception 'Ye quotation aapki nahi hai';
  end if;
  select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into inc
    from jsonb_array_elements(case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end) with ordinality t(x, o)
   where coalesce(x->>'opt', 'false') <> 'true';
  p_pick := array(select distinct v from unnest(coalesce(p_pick, '{}')) v where v between 1 and jsonb_array_length(inc) order by v);
  if cardinality(p_pick) = 0 then raise exception 'Koi item nahi chuna'; end if;

  v_date := coalesce(p_date, (now() at time zone 'Asia/Kolkata')::date);
  if v_date < (now() at time zone 'Asia/Kolkata')::date - 90 or v_date > (now() at time zone 'Asia/Kolkata')::date + 30 then
    raise exception 'Proforma ki date aaj se 90 din pehle se 30 din aage tak hi ho sakti hai';
  end if;
  v_mail := coalesce((select e.created_at from email_messages e where e.id = p_email), p_mail_at);
  if v_mail > now() + interval '1 day' then v_mail := null; end if;

  foreach i in array p_pick loop
    it := (inc -> (i - 1)) || jsonb_build_object('sr', i);
    qty := case when it->>'qty' ~ '^-?\d+(\.\d+)?$' then (it->>'qty')::numeric else 0 end;
    pr  := case when it->>'price' ~ '^-?\d+(\.\d+)?$' then (it->>'price')::numeric else 0 end;
    tx  := case when it->>'tax' ~ '^-?\d+(\.\d+)?$' then (it->>'tax')::numeric else 0 end;
    sub := sub + round(qty * pr, 2);
    tax := tax + round(round(qty * pr, 2) * tx / 100, 2);
    sel := sel || jsonb_build_array(it);
  end loop;
  grand := sub + tax;
  if coalesce(q.round_off, true) then grand := round(grand); end if;

  v_pay := round(p_pay, 2);
  if v_pay is not null and (v_pay <= 0 or v_pay > grand) then raise exception 'Amount total (GST ke saath) se zyada ya 0 nahi ho sakta'; end if;
  if v_pay = grand then v_pay := null; end if;                     -- the full amount = no separate "payable now"

  -- an AMC proforma for a part of the contract (1 month of a yearly AMC): its own period, billing named after it
  if p_amc_months is not null then
    if p_amc_months not between 1 and 60 then raise exception 'AMC period 1 se 60 mahine tak hi ho sakta hai'; end if;
    v_amc := (coalesce(q.amc, '{}'::jsonb) - 'bill_day') || jsonb_build_object('months', p_amc_months,
      'start', to_char(coalesce(p_amc_start, (q.amc->>'start')::date, (date_trunc('month', v_date) + interval '1 month')::date), 'YYYY-MM-DD'));
    if p_amc_months in (1, 3, 6, 12) then
      v_amc := v_amc || jsonb_build_object('billing', case p_amc_months when 1 then 'Monthly' when 3 then 'Quarterly' when 6 then 'Half-yearly' else 'Yearly' end || ' in advance');
    end if;
  end if;

  -- the same proforma asked twice (double click / reopen) → that one, not a second
  select * into pi from proformas
   where quotation_id = q.id and picked = p_pick and email_id is not distinct from p_email and status <> 'cancelled'
     and pi_date is not distinct from v_date and pay_amount is not distinct from v_pay and amc is not distinct from v_amc
   order by id desc limit 1;
  if found then return pi; end if;

  insert into proformas(pi_no, quotation_id, lead_id, email_id, picked, items, to_party, subtotal, tax_total, grand_total, owner_id, pi_date, pay_amount, mail_at, amc)
  values (q.quote_no, q.id, q.lead_id, p_email, p_pick, sel, q.to_party, sub, tax, grand, auth.uid(), v_date, v_pay, v_mail, v_amc)
  returning * into pi;

  if q.lead_id is not null then
    insert into activities(lead_id, user_id, kind, body)
    values (q.lead_id, auth.uid(), 'system', '📄 Proforma banaya — quotation ' || q.quote_no || ' ke item ' || array_to_string(p_pick, ', ')
            || ' (₹' || to_char(grand, 'FM99,99,99,99,990') || ' GST ke saath'
            || case when v_pay is not null then ', abhi ₹' || to_char(v_pay, 'FM99,99,99,99,990') || ' maanga' else '' end || ')'
            || case when p_amc_months is not null then ', AMC ' || p_amc_months || ' mahine ka' else '' end
            || case when p_email is not null then ', customer ke mail se' else '' end);
  end if;
  return pi;
end $function$;
revoke all on function public.proforma_make(bigint, integer[], bigint, date, numeric, timestamptz, int, date) from public, anon;
grant execute on function public.proforma_make(bigint, integer[], bigint, date, numeric, timestamptz, int, date) to authenticated;
