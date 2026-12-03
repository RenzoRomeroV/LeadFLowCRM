-- ============================================================
-- 071_ai_usage_log_ad_modes.sql
--
-- RQ2026-1001 Fase B adds two new AI call sites that log spend through
-- the existing `ai_usage_log` table (033_ai_reply_polish.sql): ad
-- caption generation and ad video storyboard generation. Both go
-- through the same multi-provider `generateReply()` path as auto-reply
-- and draft, so they fit the existing columns — only the `mode` CHECK
-- needs widening. Image generation is a separate, non-token-metered
-- OpenAI call (billed per image, not per token) and is deliberately NOT
-- logged here — logAiUsage() already no-ops when there's no token
-- usage to record, so adding an 'ad_image' mode would just write zeros.
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE ai_usage_log
  DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;

ALTER TABLE ai_usage_log
  ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'ad_caption', 'ad_video_storyboard'));
