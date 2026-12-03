import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { buildAdPerformance, type AdSpendRow, type AttributionRow, type DealRow } from '@/lib/publicidad/ad-performance'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * GET /api/publicidad/performance  (viewer+)
 *
 * The "Rendimiento" tab's data — per-ad leads/interesados/ganados/
 * perdidos/CPA (RQ2026-1005 Fase 1). Session-scoped client throughout;
 * RLS already isolates every table by account, this just adds the
 * explicit `.eq('account_id', …)` for clarity and to keep the three
 * queries independent of each other.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')

    const [{ data: attributions, error: attrErr }, { data: deals, error: dealsErr }, { data: spend, error: spendErr }] =
      await Promise.all([
        supabase.from('ad_attributions').select('contact_id, ad_id, headline, captured_at, media_type').eq('account_id', accountId),
        supabase.from('deals').select('contact_id, status, updated_at').eq('account_id', accountId),
        supabase.from('ad_spend').select('ad_id, label, amount').eq('account_id', accountId),
      ])

    if (attrErr || dealsErr || spendErr) {
      console.error('[publicidad/performance] lookup failed:', attrErr ?? dealsErr ?? spendErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    // Captador de Clientes outreach is stored here for the chatbot's
    // context, but it is not advertising.
    const adAttributions = ((attributions ?? []) as (AttributionRow & { media_type?: string | null })[]).filter(
      (a) => a.media_type !== 'prospecting',
    )
    const ads = buildAdPerformance(
      adAttributions,
      (deals ?? []) as DealRow[],
      (spend ?? []) as AdSpendRow[],
      new Date(),
    ).sort((a, b) => b.leadsCount - a.leadsCount)

    return NextResponse.json({ ads })
  } catch (err) {
    return toErrorResponse(err)
  }
}
