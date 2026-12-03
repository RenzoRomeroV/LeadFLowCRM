import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { isGa4Configured } from '@/lib/ga4/client'
import { getT } from '@/lib/i18n/translate'
import { isLeadsWebUser } from '@/lib/leads-web/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { resolveRange } from '@/lib/tracking-solmit/range'
import { getTrackingReport } from '@/lib/tracking-solmit/service'

const t = getT('Api')

/**
 * GET /api/tracking-solmit?from=YYYY-MM-DD&to=YYYY-MM-DD  (read-only)
 *
 * Tracking Solmit: GA4 traffic of solmitsac.net + the bot leads it brought
 * into the CRM. Same identity gate as Leads Web — only the account's
 * designated `leads_web_user_id`. Without the GA4 env vars the module is
 * off (501). A failure in one source still returns 200 with the other
 * parts and `failed` listing what is missing.
 */
export async function GET(request: Request) {
  try {
    const ctx = await requireRole('viewer')

    if (!isLeadsWebUser(ctx)) {
      return NextResponse.json({ error: t('leadsWeb.forbidden') }, { status: 403 })
    }

    if (!isGa4Configured()) {
      return NextResponse.json({ error: 'not_configured' }, { status: 501 })
    }

    const limit = checkRateLimit(`tracking-solmit:${ctx.userId}`, RATE_LIMITS.socialInsights)
    if (!limit.success) return rateLimitResponse(limit)

    const url = new URL(request.url)
    const resolved = resolveRange(url.searchParams.get('from'), url.searchParams.get('to'))
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: 400 })
    }

    const report = await getTrackingReport({
      supabase: ctx.supabase,
      accountId: ctx.accountId,
      range: resolved.range,
    })
    return NextResponse.json(report, { headers: { 'cache-control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in tracking-solmit GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
