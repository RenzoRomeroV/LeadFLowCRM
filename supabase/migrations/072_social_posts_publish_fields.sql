-- ============================================================
-- 072_social_posts_publish_fields.sql
--
-- RQ2026-1001 Fase C: real publish to Facebook/Instagram. 065 restricted
-- `status` to 'draft' only ("until that mechanism exists" — it now
-- does). Facebook and Instagram are published to independently (one can
-- succeed while the other fails), so the result is tracked per platform
-- rather than as a single flat status — `status` becomes a summary
-- derived from those results (draft / published / failed), not the
-- source of truth.
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE social_posts
  DROP CONSTRAINT IF EXISTS social_posts_status_check;

ALTER TABLE social_posts
  ADD CONSTRAINT social_posts_status_check
  CHECK (status IN ('draft', 'published', 'failed'));

ALTER TABLE social_posts
  ADD COLUMN IF NOT EXISTS facebook_post_id TEXT,
  ADD COLUMN IF NOT EXISTS facebook_publish_error TEXT,
  ADD COLUMN IF NOT EXISTS instagram_post_id TEXT,
  ADD COLUMN IF NOT EXISTS instagram_publish_error TEXT,
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;
