-- ============================================================
-- 070_ad_media_video_mime.sql
--
-- RQ2026-1001 Fase B: the wizard's "Generar video con IA" now produces a
-- real file (a client-side-rendered Ken Burns clip, captured as WebM via
-- MediaRecorder — see src/lib/video/ken-burns-renderer.ts). 066 scoped
-- the bucket to images only ("Fase B/C add video once Ken Burns
-- rendering exists" — that's now). Widen the bucket's allowed types and
-- raise its size cap to match MEDIA_MAX_BYTES_BY_KIND.video (16 MB) in
-- src/lib/storage/upload-media.ts; video/mp4 is listed too for a future
-- browser/encoder that produces it directly, even though today's
-- renderer only ever emits webm.
--
-- Storage RLS policies are untouched — 068 already scopes
-- read/write/update/delete by account folder regardless of mime type.
--
-- Idempotent — safe to re-run.
-- ============================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ad-media',
  'ad-media',
  TRUE,
  16777216, -- 16 MB
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'video/webm', 'video/mp4']
)
ON CONFLICT (id) DO UPDATE
SET
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
