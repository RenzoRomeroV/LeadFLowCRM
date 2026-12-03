-- ai_usage_log.mode only allowed the chat/caption/storyboard modes, so every
-- AI image generation ('ad_image') failed its usage insert and never reached
-- superadmin → Consumo. Also adds 'ad_designer' (the ad designer chat).
alter table public.ai_usage_log drop constraint if exists ai_usage_log_mode_check;
alter table public.ai_usage_log add constraint ai_usage_log_mode_check
  check (mode = any (array['auto_reply', 'draft', 'ad_caption', 'ad_video_storyboard', 'ad_image', 'ad_designer']));
