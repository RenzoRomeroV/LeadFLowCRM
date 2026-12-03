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
import { getVisitorsReport } from '@/lib/site-tracking/visitors'
import { resolveRange } from '@/lib/tracking-solmit/range'

const t = getT('Api')
const MAX_PAGE = 10_000

/**
 * GET /api/tracking-solmit/visitors?from=YYYY-MM-DD&to=YYYY-MM-DD&page=N  (read-only)
 *
 * Tracking Solmit etapa 2: the site's own per-visitor log — KPIs, the
 * sessions of the range (newest first, 25 per page) and the "hot"
 * visitors. Same gate as the module: a viewer+ session AND the account's
 * designated Leads Web user. The site_* tables have no browser policy, so
 * the data is read with the service role, scoped to the caller's account.
 * Independent of GA4: it works whether or not GA is configured.
 */
export async function GET(request: Request) {
  try {
    const ctx = await requireRole('viewer')

    if (!isLeadsWebUser(ctx)) {
      return NextResponse.json({ error: t('leadsWeb.forbidden') }, { status: 403 })
    }

    const limit = checkRateLimit(`tracking-solmit-visitors:${ctx.userId}`, RATE_LIMITS.socialInsights)
    if (!limit.success) return rateLimitResponse(limit)

    const url = new URL(request.url)
    const resolved = resolveRange(url.searchParams.get('from'), url.searchParams.get('to'))
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: 400 })
    }

    const rawPage = url.searchParams.get('page')
    const page = rawPage === null ? 1 : Number(rawPage)
    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
      return NextResponse.json({ error: 'invalid_page' }, { status: 400 })
    }

    const report = await getVisitorsReport(siteTrackingAdmin(), {
      accountId: ctx.accountId,
      range: resolved.range,
      page,
    })
    return NextResponse.json(report, { headers: { 'cache-control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in tracking-solmit visitors GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
