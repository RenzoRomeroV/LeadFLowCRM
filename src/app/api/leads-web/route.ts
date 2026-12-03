import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'
import { isLeadsWebUser } from '@/lib/leads-web/account'

const t = getT('Api')

/**
 * GET /api/leads-web?project=&q=  (read-only)
 *
 * Lists captured landing-page leads for the Leads Web module
 * (RQ2026-1004). Unlike every other module in this app, visibility is
 * a hard allowlist of exactly one designated member
 * (`accounts.leads_web_user_id`) — checked IN ADDITION to the normal
 * role gate, not instead of it. An unset leads_web_user_id (the
 * column's default) denies everyone, including the account owner.
 */
export async function GET(request: Request) {
  try {
    const ctx = await requireRole('viewer')

    if (!isLeadsWebUser(ctx)) {
      return NextResponse.json({ error: t('leadsWeb.forbidden') }, { status: 403 })
    }

    const limit = checkRateLimit(`leads-web-list:${ctx.userId}`, RATE_LIMITS.socialInsights)
    if (!limit.success) return rateLimitResponse(limit)

    const url = new URL(request.url)
    const project = url.searchParams.get('project')
    const q = url.searchParams.get('q')

    let query = ctx.supabase
      .from('landing_leads')
      .select(
        'id, contact_id, project, name, phone, email, transcript, ai_problem, ai_proposed_idea, wants_meeting, source_page, created_at',
      )
      .eq('account_id', ctx.accountId)

    if (project) query = query.eq('project', project)
    if (q) query = query.ilike('name', `%${q}%`)

    const { data, error } = await query.order('created_at', { ascending: false })
    if (error) {
      console.error('[leads-web GET] list error:', error)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    return NextResponse.json({ leads: data ?? [] })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in leads-web GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
