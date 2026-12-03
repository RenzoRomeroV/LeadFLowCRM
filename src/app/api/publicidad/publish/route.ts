import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { publishSocialPost } from '@/lib/social/publish-post'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Instagram video containers can take a while to process; polling for
// up to ~60s (waitForInstagramContainerReady's default) plus the
// Facebook/Instagram publish calls themselves needs headroom above
// Vercel's default function timeout.
export const maxDuration = 90

/**
 * POST /api/publicidad/publish  (agent+)
 *
 * Body: { post_id }
 * Manually publishes a draft now. See `publishSocialPost` (shared with
 * the Fase D scheduling sweep) for the actual publish logic and its
 * re-entrancy guarantees.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`social-publish:${userId}`, RATE_LIMITS.socialPublish)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    const postId = body && typeof body.post_id === 'string' ? body.post_id : ''
    if (!postId) {
      return NextResponse.json({ error: t('publicidad.postIdRequired') }, { status: 400 })
    }

    const outcome = await publishSocialPost(supabase, accountId, postId)
    switch (outcome.kind) {
      case 'not_found':
        return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
      case 'no_platform_selected':
        return NextResponse.json({ error: t('publicidad.noPlatformSelected') }, { status: 400 })
      case 'in_progress':
        return NextResponse.json({ error: t('publicidad.publishInProgress') }, { status: 409 })
      case 'ok':
        return NextResponse.json({
          status: outcome.status,
          facebook: outcome.facebook,
          instagram: outcome.instagram,
          alreadyPublished: outcome.alreadyPublished,
        })
      default: {
        // Exhaustiveness guard — if PublishOutcome ever grows a new
        // `kind` without a case above, this throws instead of silently
        // returning no response (which Next turns into an opaque 500).
        const _exhaustive: never = outcome
        throw new Error(`Unhandled publish outcome: ${JSON.stringify(_exhaustive)}`)
      }
    }
  } catch (err) {
    console.error('[publicidad/publish] error:', err)
    return toErrorResponse(err)
  }
}
