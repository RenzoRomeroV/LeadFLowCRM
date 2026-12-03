-- ============================================================
-- 091_ai_usage_log_cost.sql
--
-- RQ2026-1003 Fase C "Consumo": ai_usage_log gets a cost_usd column,
-- computed at write time from src/lib/ai/pricing.ts's pricing table —
-- NULL when the (provider, model) pair isn't in that table (a BYO
-- model we don't have a confirmed price for), NEVER a fabricated
-- number. Mirrors the old LeadFlow backend's own
-- backend/app/services_comercial/ai_pricing.py design exactly.
--
-- Also widens the mode CHECK to add 'ad_image' — image generation
-- (billed per-image, not per-token) was deliberately NOT logged here
-- before (071's own comment); Fase C instruments it so Consumo can
-- actually report it.
-- ============================================================

ALTER TABLE ai_usage_log ADD COLUMN IF NOT EXISTS cost_usd NUMERIC;

ALTER TABLE ai_usage_log
  DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;

ALTER TABLE ai_usage_log
  ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'ad_caption', 'ad_video_storyboard', 'ad_image'));
