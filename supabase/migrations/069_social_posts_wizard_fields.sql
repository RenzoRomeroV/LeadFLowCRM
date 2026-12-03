-- RQ2026-1001 Fase A revision: the creation modal now captures the
-- media kind (image vs. short video — video generation itself is still
-- Fase B), which platform(s) the user intends to publish to, and an
-- optional schedule — recording this intent now is honest, even though
-- the mechanism that ACTS on it (real publish, the schedule sweeper) is
-- still Fase C/D. `status` stays 'draft'-only until that mechanism
-- exists; these are just descriptive fields on the draft for now.
ALTER TABLE social_posts
  ADD COLUMN IF NOT EXISTS media_kind TEXT NOT NULL DEFAULT 'image' CHECK (media_kind IN ('image', 'video')),
  ADD COLUMN IF NOT EXISTS publish_to_facebook BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS publish_to_instagram BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
