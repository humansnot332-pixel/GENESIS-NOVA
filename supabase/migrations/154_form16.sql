-- 154: Form 16 (TDS certificate) in the HR file.
-- HR uploads one PDF per employee per financial year; the employee only sees / downloads it.
alter table public.emp_docs drop constraint if exists emp_docs_kind_check;
alter table public.emp_docs add constraint emp_docs_kind_check check (kind = any (array['aadhaar','pan','bank','edu_10','edu_12','edu_grad','edu_pg','photo','address','passport','dl','prev_offer','prev_exp','prev_relieve','payslips','other','form16']));
alter table public.emp_docs add column if not exists fy text;
alter table public.emp_docs drop constraint if exists emp_docs_fy_check;
alter table public.emp_docs add constraint emp_docs_fy_check check (fy is null or fy ~ '^20[0-9]{2}-[0-9]{2}$');
alter table public.emp_docs drop constraint if exists emp_docs_form16_fy;
alter table public.emp_docs add constraint emp_docs_form16_fy check (kind <> 'form16' or fy is not null);
create index if not exists emp_docs_form16_idx on public.emp_docs (user_id, fy) where kind = 'form16';

create or replace function public.guard_emp_docs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    new.checked_by := auth.uid(); new.checked_at := now();
    if new.status = 'bad' then
      perform public.hr_tell(new.user_id, '📎 A document was sent back — please upload it again', left(new.name || coalesce(': ' || new.note, ''), 300), '#/myfile/documents');
    end if;
  end if;
  if tg_op = 'INSERT' and not coalesce(public.hr_boss(), false) and auth.uid() is not null then
    if new.kind = 'form16' then raise exception 'Form 16 sirf HR upload kar sakta hai'; end if;
    new.status := 'pending'; new.checked_by := null; new.checked_at := null; new.note := null;
    if split_part(new.path, '/', 1) <> auth.uid()::text then raise exception 'Permission denied'; end if;
  end if;
  -- Form 16 from HR: it is the company's own document — already verified; tell the employee (once per FY per 10 min, for bulk uploads)
  if tg_op = 'INSERT' and new.kind = 'form16' then
    if new.fy is null then raise exception 'Form 16 ka financial year (FY) chuno'; end if;
    new.status := 'ok'; new.note := null; new.checked_by := auth.uid(); new.checked_at := now();
    if not exists (select 1 from public.emp_docs d where d.user_id = new.user_id and d.kind = 'form16' and d.fy = new.fy and d.uploaded_at > now() - interval '10 minutes') then
      perform public.hr_tell(new.user_id, '🧾 Your Form 16 for FY ' || new.fy || ' is here', 'Open My Documents to view or download it.', '#/myfile/documents');
    end if;
  end if;
  if tg_op = 'UPDATE' and old.kind = 'form16' and new.status <> 'ok' then new.status := 'ok'; end if;
  return new;
end $$;
