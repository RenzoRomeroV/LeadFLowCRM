import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { Ga4Error, isGa4Configured } from '@/lib/ga4/client'
import { getT } from '@/lib/i18n/translate'
import { isLeadsWebUser } from '@/lib/leads-web/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getLiveActivity } from '@/lib/tracking-solmit/service'

const t = getT('Api')

/**
 * GET /api/tracking-solmit/live  (read-only)
 *
 * Per-minute activity of solmitsac.net in the last 30 minutes (GA4 Realtime
 * API), polled every minute by the page. Same gate as the main report; the
 * result is cached 30 s server-side.
 */
export async function GET() {
  try {
    const ctx = await requireRole('viewer')

    if (!isLeadsWebUser(ctx)) {
      return NextResponse.json({ error: t('leadsWeb.forbidden') }, { status: 403 })
    }

    if (!isGa4Configured()) {
      return NextResponse.json({ error: 'not_configured' }, { status: 501 })
    }

    const limit = checkRateLimit(`tracking-solmit-live:${ctx.userId}`, RATE_LIMITS.socialInsights)
    if (!limit.success) return rateLimitResponse(limit)

    const live = await getLiveActivity()
    return NextResponse.json(live, { headers: { 'cache-control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    if (error instanceof Ga4Error) {
      console.warn(`[tracking-solmit] live failed (${error.code}): ${error.message}`)
      return NextResponse.json({ error: error.code }, { status: 502 })
    }
    console.error('Error in tracking-solmit live GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
