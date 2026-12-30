-- 241 · Login page background: the supernova video (new default) or one of the 8 drawn animations.
--   `login_scene` is a new key next to `login_animation`, so a phone that still has the old version open keeps
--   getting a name it knows. Nothing saved in the settings changes: no login_scene = the video.
create or replace function public.public_branding() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'login_animation', coalesce((select value->>'login_animation' from settings where key = 'branding'), 'network'),
    'login_scene', coalesce((select left(value->>'login_scene', 20) from settings where key = 'branding'), 'supernova'),
    'tagline', coalesce((select left(value->>'tagline', 80) from settings where key = 'branding'), 'Smart IT. Smarter sales.'),
    'company', coalesce((select jsonb_build_object('name', left(value->>'name', 80), 'mobile', left(value->>'mobile', 40),
                                                   'email', left(value->>'email', 120), 'website', left(value->>'website', 200))
                         from settings where key = 'company'), '{}'::jsonb))
$$;
