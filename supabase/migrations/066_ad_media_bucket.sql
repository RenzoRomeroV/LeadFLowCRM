-- ============================================================
-- 066_ad_media_bucket.sql
--
-- Adds the `ad-media` Supabase Storage bucket for Publicidad (RQ2026-1001
-- Fase A) — manually-uploaded images attached to a draft social post.
-- Mirrors `chat-media` (migration 023) exactly: same account-scoped path
-- convention and storage RLS, public bucket so published posts/previews
-- can be fetched without auth.
--
-- Images only in this phase (Fase B/C add video once Ken Burns rendering
-- exists) — 5 MB cap, matching MEDIA_MAX_BYTES_BY_KIND.image in
-- src/lib/storage/upload-media.ts so the bucket never accepts what the
-- client already rejects.
--
-- Idempotent — safe to re-run.
-- ============================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'ad-media',
  'ad-media',
  TRUE,
  5242880, -- 5 MB
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Ad media is publicly readable" ON storage.objects;
CREATE POLICY "Ad media is publicly readable"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'ad-media');

DROP POLICY IF EXISTS "Members can upload ad media" ON storage.objects;
CREATE POLICY "Members can upload ad media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'ad-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Members can update ad media" ON storage.objects;
CREATE POLICY "Members can update ad media"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'ad-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Members can delete ad media" ON storage.objects;
CREATE POLICY "Members can delete ad media"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'ad-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );
