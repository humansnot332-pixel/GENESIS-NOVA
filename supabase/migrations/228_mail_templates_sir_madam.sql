-- Quotation and renewal mails: "Dear Sir/Madam" (no name), and the renewal templates also give the new period.
-- {{period_text}} is empty when no period is known; a missing {{due_date}} takes its words with it (fillTemplate in core.js).
-- Only the company's own templates; a template somebody made for themselves is not touched.
update public.message_templates
   set body = replace(replace(body, 'Dear {{contact_name|Sir/Madam}},', 'Dear Sir/Madam,'), 'Namaste {{contact_name|Sir/Madam}},', 'Namaste Sir/Madam,')
 where is_shared and channel = 'email' and stage in ('quote', 'renewal') and body like '%{{contact_name|Sir/Madam}},%';

update public.message_templates
   set body = regexp_replace(regexp_replace(body,
         '(is due for renewal on \*{0,2}\{\{due_date\}\}\*{0,2})\.', '\1{{period_text}}.'),
         '(ko renewal ke liye due hai)\.', '\1{{period_text}}.')
 where is_shared and stage = 'renewal' and body not like '%{{period_text}}%';
