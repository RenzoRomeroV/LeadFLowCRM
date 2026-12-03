import { after, NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { monthlyPageCap, monthlyPagesUsed, requireProspecting } from '@/lib/prospecting/access'
import { buildCombos, estimatePages } from '@/lib/prospecting/combos'
import { processSearchJob } from '@/lib/prospecting/search-job'

export const maxDuration = 60

/** Time the request itself spends searching before the cron takes over. */
const FIRST_RUN_BUDGET_MS = 45_000

/**
 * POST /api/prospecting/search {rubros: string[], ubigeos: string[]} —
 * Captador de Clientes: one Google Maps search per rubro × district, run in
 * the background (this request starts it; the cron keeps it going). Refused
 * when the monthly Google cap can't cover even one page per combination.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireProspecting('admin')
    const apiKey = process.env.GOOGLE_PLACES_API_KEY
    if (!apiKey) return NextResponse.json({ error: 'not_configured' }, { status: 501 })

    const limit = checkRateLimit(`prospecting-search:${ctx.userId}`, RATE_LIMITS.socialInsights)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const rubros = Array.isArray(body?.rubros) ? (body!.rubros as unknown[]).filter((r): r is string => typeof r === 'string') : []
    const ubigeos = Array.isArray(body?.ubigeos) ? (body!.ubigeos as unknown[]).filter((u): u is string => typeof u === 'string') : []
    const combos = buildCombos(rubros, ubigeos)
    if (!combos.length) return NextResponse.json({ error: 'invalid_input' }, { status: 400 })

    const admin = supabaseAdmin()
    const pagesCap = monthlyPageCap()
    const pagesUsed = await monthlyPagesUsed(admin, ctx.accountId, new Date())
    if (combos.length > pagesCap - pagesUsed) {
      return NextResponse.json({ error: 'monthly_cap', pagesUsed, pagesCap, needed: combos.length }, { status: 429 })
    }

    const { data: job, error } = await admin
      .from('prospect_searches')
      .insert({
        account_id: ctx.accountId,
        query: [...new Set(combos.map((c) => c.rubro))].join(', ').slice(0, 500),
        location: [...new Set(combos.map((c) => c.district))].join(', ').slice(0, 500),
        combos,
        status: 'queued',
        created_by: ctx.userId,
      })
      .select('id')
      .single()
    if (error || !job) throw new Error(error?.message || 'search insert failed')
    const searchId = (job as { id: string }).id

    after(() =>
      processSearchJob(admin, searchId, { apiKey, cap: pagesCap, budgetMs: FIRST_RUN_BUDGET_MS, now: new Date() }).catch((err) =>
        console.error('[prospecting] first search run failed:', err),
      ),
    )

    return NextResponse.json(
      { searchId, combos: combos.length, estimate: estimatePages(combos.length), pagesUsed, pagesCap },
      { status: 202 },
    )
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting search:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
