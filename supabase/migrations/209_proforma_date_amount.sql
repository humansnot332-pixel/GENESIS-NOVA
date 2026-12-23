-- 209: a proforma can carry its own date, the amount asked for now (full / advance) and the date of the customer's mail.
--  · pi_date   — the date printed on the proforma (default: the day it is made; 90 days back … 30 ahead)
--  · pay_amount— asked now, e.g. a 50 % advance (null = the full total; never more than the total)
--  · mail_at   — "as per your mail of …": the reply mail's date, else what the salesperson picked
-- The lines and prices still come only from the quotation (nothing can be priced differently).
alter table public.proformas add column if not exists pi_date date;
alter table public.proformas add column if not exists pay_amount numeric(14,2);
alter table public.proformas add column if not exists mail_at timestamptz;

drop function if exists public.proforma_make(bigint, integer[], bigint);
create or replace function public.proforma_make(p_quote bigint, p_pick integer[], p_email bigint default null,
                                                p_date date default null, p_pay numeric default null, p_mail_at timestamptz default null)
returns proformas
language plpgsql
security definer
set search_path to 'public'
as $function$
declare q quotations; inc jsonb; sel jsonb := '[]'::jsonb; i int; it jsonb; qty numeric; pr numeric; tx numeric;
        sub numeric := 0; tax numeric := 0; grand numeric; pi proformas; v_date date; v_pay numeric; v_mail timestamptz;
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

  -- the same proforma asked twice (double click / reopen) → that one, not a second
  select * into pi from proformas
   where quotation_id = q.id and picked = p_pick and email_id is not distinct from p_email and status <> 'cancelled'
     and pi_date is not distinct from v_date and pay_amount is not distinct from v_pay
   order by id desc limit 1;
  if found then return pi; end if;

  insert into proformas(pi_no, quotation_id, lead_id, email_id, picked, items, to_party, subtotal, tax_total, grand_total, owner_id, pi_date, pay_amount, mail_at)
  values (q.quote_no, q.id, q.lead_id, p_email, p_pick, sel, q.to_party, sub, tax, grand, auth.uid(), v_date, v_pay, v_mail)
  returning * into pi;

  if q.lead_id is not null then
    insert into activities(lead_id, user_id, kind, body)
    values (q.lead_id, auth.uid(), 'system', '📄 Proforma banaya — quotation ' || q.quote_no || ' ke item ' || array_to_string(p_pick, ', ')
            || ' (₹' || to_char(grand, 'FM99,99,99,99,990') || ' GST ke saath'
            || case when v_pay is not null then ', abhi ₹' || to_char(v_pay, 'FM99,99,99,99,990') || ' maanga' else '' end || ')'
            || case when p_email is not null then ', customer ke mail se' else '' end);
  end if;
  return pi;
end $function$;
revoke all on function public.proforma_make(bigint, integer[], bigint, date, numeric, timestamptz) from public, anon;
grant execute on function public.proforma_make(bigint, integer[], bigint, date, numeric, timestamptz) to authenticated;
