-- 181 (17 Dec 2026): Watchtower watches enquiry mails → RFQs (outlook-sync v16 / mail-sync v19, _shared/enquiry.ts v2).
--  · new check + hour row "enq":
--      - an enquiry mail that should have become an RFQ but failed (mail_enquiry_log result 'error') → "Enquiry mail → RFQ failed"
--      - safety net for the v2 rule: an RFQ made from a mail that reads like a vendor SENDING a price list
--        (price list + "please find / attached …", no "send / need / quote …") → "Auto RFQ looks like a vendor price list"
--  · ops_snapshot gets an 'enq' block: last 24 h → RFQs made, vendor mails skipped, incomplete, failed, other skips.
-- ops_tick / ops_snapshot keep their bodies; only these parts are swapped in place (safe to run twice).
do $m$
declare d text; n int;
  sec text := $q$
  -- 10 · enquiry mails → RFQs (outlook-sync / mail-sync): failed RFQ inserts · an auto RFQ that reads like a vendor's price list
  for r in select coalesce(reason, 'error') rs, max(subject) sj, count(*) c from mail_enquiry_log
            where result = 'error' and at > since - interval '1 minute' group by 1 loop
    perform ops_note('enq:err:' || md5(r.rs), 'enquiry', 'med', 'Enquiry mail → RFQ failed',
      left(r.rs || coalesce(E'\nMail: ' || r.sj, ''), 1500), 'function · outlook-sync / mail-sync',
      'An enquiry mail passed the rule but the RFQ insert failed — read the error, check the rfqs table / triggers and the function log, then make the RFQ by hand from the mail.', null, r.c::int);
    s_enq := 2;
  end loop;
  for r in select x.id, x.rfq_no, x.company, x.product from rfqs x
            where x.source = 'email' and x.created_at > since - interval '1 minute'
              and (coalesce(x.product, '') || ' ' || coalesce(x.details, '')) ~* '(price\s*-?\s*lists?|pricelists?|rate\s*(list|card)s?|price\s+sheets?)'
              and (coalesce(x.product, '') || ' ' || coalesce(x.details, '')) ~* '(please\s+find|\mpfa\M|attached|attachment|enclosed|herewith)'
              and (coalesce(x.product, '') || ' ' || coalesce(x.details, '')) !~* '\m(send|share|provide|need|needed|require|required|want|looking\s+for|kindly\s+quote|please\s+quote|quote\s+us)\M' loop
    perform ops_note('enq:vendor:' || r.id, 'enquiry', 'med', 'Auto RFQ looks like a vendor price list — ' || coalesce(r.rfq_no, '#' || r.id),
      coalesce(r.company, '') || ' · ' || coalesce(r.product, ''), 'function · outlook-sync / mail-sync (_shared/enquiry.ts)',
      'A mail that seems to SEND us a price list became an RFQ. Open the RFQ: if it is a vendor mail, remove it (and the lead it made) and tighten sendsPriceList() in _shared/enquiry.ts for both functions.', null, 1);
    s_enq := greatest(s_enq, 1);
  end loop;

  -- the hour squares$q$;
begin
  -- ---------------------------------------------------------------- ops_tick
  d := pg_get_functiondef('public.ops_tick'::regproc);
  if position('enq:vendor:' in d) = 0 then
    n := 0;
    if position('s_adsk int := 0;' in d) > 0 then d := replace(d, 's_adsk int := 0;', 's_adsk int := 0; s_enq int := 0;'); n := n + 1; end if;
    if position(E'\n  -- the hour squares' in d) > 0 then d := replace(d, E'\n  -- the hour squares', sec); n := n + 1; end if;
    if position($q$('adsk', s_adsk)) x(c, v)$q$ in d) > 0 then d := replace(d, $q$('adsk', s_adsk)) x(c, v)$q$, $q$('adsk', s_adsk), ('enq', s_enq)) x(c, v)$q$); n := n + 1; end if;
    if n <> 3 then raise exception '181: ops_tick — only % of 3 places found', n; end if;
    execute d;
  end if;

  -- ---------------------------------------------------------------- ops_snapshot
  d := pg_get_functiondef('public.ops_snapshot'::regproc);
  if position($q$'enq', $q$ in d) = 0 then
    if position($q$    'hours', (select jsonb_object_agg$q$ in d) = 0 then raise exception '181: ops_snapshot — hours line not found'; end if;
    d := replace(d, $q$    'hours', (select jsonb_object_agg$q$, $q$    'enq', (select jsonb_build_object(
              'rfq', count(*) filter (where result = 'rfq'),
              'vendor', count(*) filter (where result = 'skip' and reason ilike 'vendor%'),
              'incomplete', count(*) filter (where result = 'incomplete'),
              'fails', count(*) filter (where result = 'error'),
              'skipped', count(*) filter (where result = 'skip' and coalesce(reason, '') not ilike 'vendor%'),
              'last_rfq', (select max(x.created_at) from rfqs x where x.source = 'email'))
              from mail_enquiry_log where at > now() - interval '24 hours'),
    'hours', (select jsonb_object_agg$q$);
    execute d;
  end if;
end $m$;
