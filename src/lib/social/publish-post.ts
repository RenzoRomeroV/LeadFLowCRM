import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  createInstagramMediaContainer,
  publishFacebookPost,
  publishInstagramContainer,
  waitForInstagramContainerReady,
  type AdMediaKind,
} from './meta-api'
import { computePublishStatus, type PlatformPublishResult } from './publish-status'
import { getT } from '@/lib/i18n/translate'
import { composePostCaption, type PostWhatsappContact } from '@/lib/publicidad/whatsapp-link'

const t = getT('Api')

const AD_MEDIA_BUCKET = 'ad-media'

/** A claim self-heals (becomes reclaimable) after this long with no
 *  completed attempt — covers a crashed/timed-out run rather than
 *  blocking the post forever. */
const CLAIM_STALE_MS = 5 * 60 * 1000

interface SocialPostRow {
  id: string
  body: string
  media_path: string | null
  media_kind: AdMediaKind
  publish_to_facebook: boolean
  publish_to_instagram: boolean
  facebook_post_id: string | null
  facebook_publish_error: string | null
  instagram_post_id: string | null
  instagram_publish_error: string | null
  published_at: string | null
  product_id: string | null
  whatsapp_number: string | null
  ref_code: string | null
}

interface SocialAccountRow {
  external_id: string
  access_token: string
}

export type PublishOutcome =
  | { kind: 'not_found' }
  | { kind: 'no_platform_selected' }
  | { kind: 'in_progress' }
  | {
      kind: 'ok'
      status: 'published' | 'failed'
      facebook: PlatformPublishResult
      instagram: PlatformPublishResult
      alreadyPublished?: boolean
    }

/**
 * Publish a single post to each platform it's marked for and hasn't
 * already succeeded on — the shared core behind both the manual
 * "Publicar ahora" route (`/api/publicidad/publish`) and the scheduling
 * sweep (`/api/publicidad/scheduled-sweep`, Fase D). Takes a plain
 * Supabase client so either caller's own (RLS-scoped user client, or
 * the service-role admin client the sweep has no user session to get
 * one from) works identically.
 *
 * Claiming: the FIRST thing this does is an atomic UPDATE...RETURNING
 * that stamps `publish_attempt_at`, scoped to rows where that stamp is
 * null or older than 5 minutes. This is what makes it safe for BOTH
 * callers to race on the same post — a manual click landing at the
 * same instant as a sweep run, or two overlapping sweep runs — without
 * duplicate-posting: Postgres row-locks the UPDATE, so the loser's
 * WHERE clause no longer matches once the winner has committed its
 * stamp, and it gets `{kind: 'in_progress'}` instead of a second
 * attempt. (Found in review: an earlier version only claimed inside
 * the sweep route, so a manual click during a sweep run could still
 * race it — moving the claim in here closes that for both callers.)
 *
 * Re-entrancy: a platform that already has a stored post id is NEVER
 * re-attempted, and each platform's result is written to the row as
 * soon as that platform's own attempt finishes (not batched into one
 * update at the end) — see the Fase C review fix this was extracted
 * from for the full rationale (duplicate posts on retry).
 */
export async function publishSocialPost(
  supabase: SupabaseClient,
  accountId: string,
  postId: string,
): Promise<PublishOutcome> {
  const staleCutoff = new Date(Date.now() - CLAIM_STALE_MS).toISOString()
  const { data: claimedRows, error: claimErr } = await supabase
    .from('social_posts')
    .update({ publish_attempt_at: new Date().toISOString() })
    .eq('id', postId)
    .eq('account_id', accountId)
    .or(`publish_attempt_at.is.null,publish_attempt_at.lt.${staleCutoff}`)
    .select(
      'id, body, media_path, media_kind, publish_to_facebook, publish_to_instagram, facebook_post_id, facebook_publish_error, instagram_post_id, instagram_publish_error, published_at, product_id, whatsapp_number, ref_code',
    )
  if (claimErr) {
    console.error('[publishSocialPost] claim error:', claimErr)
    throw claimErr
  }

  if (!claimedRows || claimedRows.length === 0) {
    // Either there's no such post for this account, or someone else
    // (the sweep, another request) is already mid-attempt on it. A
    // plain lookup (not atomic — only used to pick the right message)
    // tells the two apart.
    const { data: existing } = await supabase
      .from('social_posts')
      .select('id')
      .eq('id', postId)
      .eq('account_id', accountId)
      .maybeSingle()
    return existing ? { kind: 'in_progress' } : { kind: 'not_found' }
  }
  const post = claimedRows[0] as SocialPostRow

  if (!post.publish_to_facebook && !post.publish_to_instagram) {
    // Not retryable by the sweep as-is (the wizard requires a platform
    // before saving, so this is a defensive, not expected, state) —
    // fail it outright so it stops getting reclaimed every 5 minutes
    // forever with nothing to show for it.
    await supabase.from('social_posts').update({ status: 'failed' }).eq('id', postId).eq('account_id', accountId)
    return { kind: 'no_platform_selected' }
  }

  const mediaUrl = post.media_path
    ? supabase.storage.from(AD_MEDIA_BUCKET).getPublicUrl(post.media_path).data.publicUrl
    : null

  const facebook: PlatformPublishResult = {
    requested: post.publish_to_facebook,
    postId: post.facebook_post_id,
    error: post.publish_to_facebook ? post.facebook_publish_error : null,
  }
  const instagram: PlatformPublishResult = {
    requested: post.publish_to_instagram,
    postId: post.instagram_post_id,
    error: post.publish_to_instagram ? post.instagram_publish_error : null,
  }

  const needsFacebook = facebook.requested && facebook.postId == null
  const needsInstagram = instagram.requested && instagram.postId == null

  if (!needsFacebook && !needsInstagram) {
    return { kind: 'ok', status: 'published', facebook, instagram, alreadyPublished: true }
  }

  let socialAccounts: { platform: string; external_id: string; access_token: string }[] = []
  {
    const platforms = [needsFacebook ? 'facebook' : null, needsInstagram ? 'instagram' : null].filter(
      (p): p is string => p != null,
    )
    const { data, error: accountsErr } = await supabase
      .from('social_accounts')
      .select('platform, external_id, access_token')
      .eq('account_id', accountId)
      .in('platform', platforms)
    if (accountsErr) {
      console.error('[publishSocialPost] social_accounts lookup error:', accountsErr)
      throw accountsErr
    }
    socialAccounts = data ?? []
  }
  const accountsByPlatform = new Map<string, SocialAccountRow>(
    socialAccounts.map((row) => [row.platform, { external_id: row.external_id, access_token: row.access_token }]),
  )

  // "Escríbenos por WhatsApp" (whatsapp-link.ts): appended at publish time,
  // never stored in body, so editing the post never duplicates it.
  let contact: PostWhatsappContact | null = null
  if (post.whatsapp_number && post.ref_code) {
    let productName: string | null = null
    if (post.product_id) {
      const { data: product } = await supabase
        .from('products')
        .select('name')
        .eq('id', post.product_id)
        .eq('account_id', accountId)
        .maybeSingle()
      productName = (product as { name?: string } | null)?.name ?? null
    }
    contact = { whatsappNumber: post.whatsapp_number, refCode: post.ref_code, productName }
  }

  if (needsFacebook) {
    const account = accountsByPlatform.get('facebook')
    if (!account) {
      facebook.error = t('publicidad.platformNotConnected', { platform: 'Facebook' })
    } else {
      try {
        const pageAccessToken = decrypt(account.access_token)
        const result = await publishFacebookPost({
          pageId: account.external_id,
          pageAccessToken,
          mediaUrl,
          mediaKind: post.media_kind,
          caption: composePostCaption(post.body, 'facebook', contact),
        })
        facebook.postId = result.postId
        facebook.error = null
      } catch (err) {
        console.error('[publishSocialPost] facebook publish failed:', err)
        facebook.error = err instanceof Error ? err.message : t('publicidad.publishFailed')
      }
    }
    await writePlatformResult(supabase, postId, accountId, 'facebook', facebook)
  }

  if (needsInstagram) {
    const account = accountsByPlatform.get('instagram')
    if (!account) {
      instagram.error = t('publicidad.platformNotConnected', { platform: 'Instagram' })
    } else if (!mediaUrl) {
      instagram.error = t('publicidad.instagramRequiresMedia')
    } else if (post.media_kind === 'video') {
      // The wizard's AI video generator only produces WebM
      // (ken-burns-renderer.ts), which Instagram's Content Publishing
      // API does not accept.
      instagram.error = t('publicidad.instagramVideoNotSupported')
    } else {
      try {
        const accessToken = decrypt(account.access_token)
        const { containerId } = await createInstagramMediaContainer({
          igUserId: account.external_id,
          accessToken,
          mediaUrl,
          mediaKind: post.media_kind,
          caption: composePostCaption(post.body, 'instagram', contact),
        })
        await waitForInstagramContainerReady({ containerId, accessToken })
        const result = await publishInstagramContainer({
          igUserId: account.external_id,
          accessToken,
          containerId,
        })
        instagram.postId = result.postId
        instagram.error = null
      } catch (err) {
        console.error('[publishSocialPost] instagram publish failed:', err)
        instagram.error = err instanceof Error ? err.message : t('publicidad.publishFailed')
      }
    }
    await writePlatformResult(supabase, postId, accountId, 'instagram', instagram)
  }

  const status = computePublishStatus(facebook, instagram)
  const { error: finalErr } = await supabase
    .from('social_posts')
    .update({
      status,
      published_at: status === 'published' ? (post.published_at ?? new Date().toISOString()) : null,
    })
    .eq('id', postId)
    .eq('account_id', accountId)
  if (finalErr) {
    console.error('[publishSocialPost] status update error:', finalErr)
    throw finalErr
  }

  return { kind: 'ok', status, facebook, instagram }
}

async function writePlatformResult(
  supabase: SupabaseClient,
  postId: string,
  accountId: string,
  platform: 'facebook' | 'instagram',
  result: PlatformPublishResult,
): Promise<void> {
  const row =
    platform === 'facebook'
      ? { facebook_post_id: result.postId, facebook_publish_error: result.error }
      : { instagram_post_id: result.postId, instagram_publish_error: result.error }
  const { error } = await supabase.from('social_posts').update(row).eq('id', postId).eq('account_id', accountId)
  if (error) {
    // Best-effort — see the docblock above on re-entrancy: a failed
    // intermediate write just means a retry might redo this platform,
    // which is the same residual risk already accepted elsewhere.
    console.error(`[publishSocialPost] ${platform} result write failed:`, error)
  }
}
