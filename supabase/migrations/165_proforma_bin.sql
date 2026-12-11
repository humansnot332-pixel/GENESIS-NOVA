-- 165 · Deleted proformas go to the Recycle bin (v236)
-- proformas had no audit trigger and were not an "undo table", so a deleted proforma left no trace:
-- no ↩ Undo, nothing in Undo · Recent changes → 🗑 Recycle bin. Now it is audited like quotations
-- (restore puts it back with the same PI number — proformas have no numbering trigger).
-- The Recycle bin also lists deleted OBFs and Vendor POs, which were audited but left out of its list.

drop trigger if exists audit_proformas on public.proformas;
create trigger audit_proformas after insert or update or delete on public.proformas
  for each row execute function public.audit();

create or replace function public.undo_tables() returns text[]
language sql immutable set search_path = public as $$
  select array['leads','rfqs','quotations','products','renewals','orders','invoices','payments','tickets','tasks','message_templates',
               'activities','visits','email_messages','product_cost','vendor_prices','obfs','purchase_orders','proformas']
$$;

create or replace function public.undo_label(t text) returns text
language sql immutable set search_path = public as $$
  select case t when 'leads' then 'Lead' when 'rfqs' then 'RFQ' when 'quotations' then 'Quotation' when 'products' then 'Product'
    when 'renewals' then 'Renewal' when 'orders' then 'Order' when 'invoices' then 'Invoice' when 'payments' then 'Payment'
    when 'tickets' then 'Ticket' when 'tasks' then 'Task' when 'message_templates' then 'Template' when 'activities' then 'Activity'
    when 'visits' then 'Visit' when 'obfs' then 'OBF' when 'purchase_orders' then 'Vendor PO' when 'email_messages' then 'Email'
    when 'proformas' then 'Proforma' else t end
$$;

create or replace function public.undo_name(j jsonb) returns text
language sql immutable set search_path = public as $$
  select left(coalesce(j->>'company', j->>'quote_no', j->>'order_no', j->>'invoice_no', j->>'ticket_no', j->>'obf_no', j->>'po_no', j->>'pi_no',
                       j->>'title', j->>'name', j->>'product', j->>'subject', j->>'body', '#' || (j->>'id')), 80)
$$;

create or replace function public.recent_changes(p_scope text default 'mine', p_limit int default 40)
returns table (tx bigint, at timestamptz, actor uuid, summary text, rows int, undone boolean, can boolean, why text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_active() then return; end if;
  if p_scope in ('team', 'bin') and not public.is_manager() then p_scope := 'mine'; end if;
  return query
  with g as (
    select a.txid, min(a.at) at, max(a.actor::text)::uuid actor, count(*)::int n,
           bool_or(a.action = 'delete' and a.table_name in ('leads','rfqs','quotations','products','orders','invoices','tickets','renewals','tasks',
                                                            'message_templates','payments','obfs','purchase_orders','proformas')) has_del
    from audit_log a
    where a.txid is not null and a.undo_of is null and a.table_name = any(undo_tables())
      and a.at > now() - case when p_scope = 'mine' then interval '24 hours' else interval '30 days' end
      and (p_scope <> 'mine' or a.actor = auth.uid())
    group by a.txid
  )
  select g.txid, g.at, g.actor, public.change_summary(g.txid), g.n,
         exists (select 1 from undo_state s where s.txid = g.txid),
         public.undo_allowed(g.txid) is null, public.undo_allowed(g.txid)
  from g
  where p_scope <> 'bin' or (g.has_del and not exists (select 1 from undo_state s where s.txid = g.txid))
  order by g.at desc
  limit least(greatest(p_limit, 1), 200);
end $$;
