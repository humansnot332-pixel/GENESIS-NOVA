-- 253 · Quotations page: "who made it" filter.
-- How many quotations each person made, as the caller may see them (security invoker: row-level security decides).
-- A CRM quotation has an owner; an old ERP one has only the name that was written in it (erp_by).
-- Renewal drafts live in their own tab and are not counted. Answered from quotations_list_cnt_idx alone.
create or replace function public.quote_makers()
returns table (owner_id uuid, erp_by text, n bigint)
language sql stable security invoker set search_path to 'public' as $$
  select q.owner_id, case when q.owner_id is null then q.erp_by end, count(*)
    from quotations q
   where not q.ren_draft
   group by 1, 2
$$;
revoke all on function public.quote_makers() from public, anon;
grant execute on function public.quote_makers() to authenticated;
