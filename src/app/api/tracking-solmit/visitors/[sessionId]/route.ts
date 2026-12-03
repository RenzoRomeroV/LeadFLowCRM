import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'
import { isLeadsWebUser } from '@/lib/leads-web/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { siteTrackingAdmin } from '@/lib/site-tracking/admin-client'
import { isUuid } from '@/lib/site-tracking/payload'
import { getSessionTimeline } from '@/lib/site-tracking/visitors'

const t = getT('Api')

/**
 * GET /api/tracking-solmit/visitors/[sessionId]  (read-only)
 *
 * One recorded visit with its second-by-second timeline (page views,
 * clicks, bot, lead, leave). Same gate as the module; 404 when the
 * session is not this account's (or was purged after 90 days).
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  try {
    const auth = await requireRole('viewer')

    if (!isLeadsWebUser(auth)) {
      return NextResponse.json({ error: t('leadsWeb.forbidden') }, { status: 403 })
    }

    const limit = checkRateLimit(`tracking-solmit-visit:${auth.userId}`, RATE_LIMITS.socialInsights)
    if (!limit.success) return rateLimitResponse(limit)

    const { sessionId } = await params
    if (!isUuid(sessionId)) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 })
    }

    const timeline = await getSessionTimeline(siteTrackingAdmin(), {
      accountId: auth.accountId,
      sessionId: sessionId.toLowerCase(),
    })
    if (!timeline) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    return NextResponse.json(timeline, { headers: { 'cache-control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in tracking-solmit visit GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
