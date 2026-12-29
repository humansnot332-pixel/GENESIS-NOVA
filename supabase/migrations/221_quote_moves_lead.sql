-- 221 · the customer's status follows the quotation (only forward):
--   quotation sent → a New / Contacted / Interested lead becomes "Quote sent"
--   quotation won  → the lead becomes "Won" (its lock then never ends)
-- Until now only an approved OBF did this, so the Pipeline showed "New" for customers who already had a quotation.
-- Not for old ERP imports, not on Undo, and never on a lead that someone else than the quotation's maker holds
-- (they sell their own product line there — migration 187; that line is locked by quote_won_line).
create or replace function public.quote_moves_lead() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_sys text := current_setting('crm.sys', true);
begin
  if new.lead_id is null or new.import_batch is not null or public.undoing() then return null; end if;
  if new.status::text not in ('sent', 'won') or (tg_op = 'UPDATE' and new.status is not distinct from old.status) then return null; end if;
  perform set_config('crm.sys', 'on', true);
  update leads l set status = (case when new.status::text = 'won' then 'won' else 'quote_sent' end)::lead_status,
      deal_value = case when new.status::text = 'won' then new.grand_total else coalesce(l.deal_value, new.grand_total) end
    where l.id = new.lead_id and (new.owner_id is null or l.owner_id is null or l.owner_id = new.owner_id)
      and l.status::text = any (case when new.status::text = 'won' then array['new','contacted','interested','quote_sent','demo','negotiation','lost'] else array['new','contacted','interested'] end);
  perform set_config('crm.sys', coalesce(v_sys, 'off'), true);
  return null;
exception when others then      -- the status is a help: it must never stop a quotation from being saved
  perform set_config('crm.sys', coalesce(v_sys, 'off'), true);
  raise warning 'quote_moves_lead: %', sqlerrm; return null;
end $$;
revoke all on function public.quote_moves_lead() from public, anon, authenticated;
drop trigger if exists quotes_zy_lead on public.quotations;
create trigger quotes_zy_lead after insert or update of status on public.quotations for each row execute function public.quote_moves_lead();
