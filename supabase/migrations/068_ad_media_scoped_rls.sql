-- Found in final review: 066_ad_media_bucket.sql copied the ORIGINAL
-- 023_chat_media.sql storage policies, which 043_storage_scoped_select.sql
-- and 055_authz_membership_holes.sql have since tightened for chat-media/
-- flow-media. 066 reintroduced both holes for ad-media:
--   (a) viewers (not just owner/admin/agent) could write/delete images,
--   (b) anyone (including anon) could LIST the bucket's contents via the
--       public SELECT policy, revealing every account's folder/filenames.
-- A "public" bucket's getPublicUrl() serves objects through Storage's
-- dedicated public-object route, which does NOT go through these RLS
-- policies at all -- so scoping SELECT down here does not break Meta's
-- ability to fetch a published image's URL (same reasoning 043 already
-- established for chat-media/flow-media).
DROP POLICY IF EXISTS "Ad media is publicly readable" ON storage.objects;

DROP POLICY IF EXISTS "Members can read ad media" ON storage.objects;
CREATE POLICY "Members can read ad media"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'ad-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Members can upload ad media" ON storage.objects;
CREATE POLICY "Members can upload ad media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'ad-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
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
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  )
  WITH CHECK (
    bucket_id = 'ad-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND p.account_role IN ('owner', 'admin', 'agent')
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
        AND p.account_role IN ('owner', 'admin', 'agent')
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );
