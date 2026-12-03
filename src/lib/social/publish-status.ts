export interface PlatformPublishResult {
  /** Whether the post was supposed to go to this platform at all. */
  requested: boolean
  postId: string | null
  error: string | null
}

/**
 * Facebook and Instagram are published to independently — one can
 * succeed while the other fails. The post's overall `status` is a
 * summary of that, not a separate source of truth: "published" if
 * EITHER requested platform actually got a post id, "failed" otherwise
 * (including the case where nothing was requested, which shouldn't
 * happen — the route validates at least one platform is selected before
 * calling this).
 */
export function computePublishStatus(
  facebook: PlatformPublishResult,
  instagram: PlatformPublishResult,
): 'published' | 'failed' {
  const succeeded =
    (facebook.requested && facebook.postId != null) || (instagram.requested && instagram.postId != null)
  return succeeded ? 'published' : 'failed'
}
