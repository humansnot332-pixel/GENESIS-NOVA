-- 238: mail subjects no longer end with "– Genesis Infoserve" (the sender's name already says it).
-- Only at the end: "Genesis Infoserve – IT Infrastructure Solutions for …" and "Following up – Genesis Infoserve | …" stay as they are.
update public.message_templates
   set subject = regexp_replace(subject, '\s*[–—|-]\s*Genesis Infoserve\s*$', '')
 where channel = 'email' and subject ~ '\S\s*[–—|-]\s*Genesis Infoserve\s*$';
