-- ============================================================
-- 074_social_posts_publish_attempt.sql
--
-- RQ2026-1001 Fase D: the scheduling sweeper (GET
-- /api/publicidad/scheduled-sweep) claims a due post before publishing
-- it, the same way automation_pending_executions rows are claimed in
-- src/app/api/automations/cron/route.ts — otherwise two overlapping
-- sweep runs (or the sweep racing a manual "Publicar ahora" click)
-- could both start publishing the same post at once.
--
-- `publish_attempt_at` is a staleness-based claim, not a lock: a sweep
-- claims a post by stamping this column with now(), and only treats a
-- post as claimable when it's null or older than 5 minutes — so a
-- crashed/timed-out attempt self-heals into claimable again instead of
-- blocking that post forever.
--
-- Idempotent — safe to re-run.
-- ============================================================

ALTER TABLE social_posts
  ADD COLUMN IF NOT EXISTS publish_attempt_at TIMESTAMPTZ;
