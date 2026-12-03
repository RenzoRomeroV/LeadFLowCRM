import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import type { AdSpendRow, DealRow } from '@/lib/publicidad/ad-performance'
import { buildRanking, type RankAttribution } from '@/lib/publicidad/ranking'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** "2026-12-01" → that day's start (or end) in Lima (UTC-5, no DST). */
function limaDay(value: string | null, end: boolean): Date | undefined | null {
  if (!value) return undefined
  if (!DAY.test(value)) return null
  const d = new Date(`${value}T${end ? '23:59:59.999' : '00:00:00'}-05:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * GET /api/publicidad/ranking?from=YYYY-MM-DD&to=YYYY-MM-DD  (viewer+)
 *
 * Which posts and networks brought the most sales and leads, counting the
 * leads that arrived in the range. Same tables as Rendimiento.
 */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')

    const params = new URL(request.url).searchParams
    const from = limaDay(params.get('from'), false)
    const to = limaDay(params.get('to'), true)
    if (from === null || to === null) {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }

    const [{ data: attributions, error: attrErr }, { data: deals, error: dealsErr }, { data: spend, error: spendErr }] =
      await Promise.all([
        supabase
          .from('ad_attributions')
          .select('contact_id, ad_id, headline, captured_at, media_type, source_url')
          .eq('account_id', accountId),
        supabase.from('deals').select('contact_id, status, updated_at').eq('account_id', accountId),
        supabase.from('ad_spend').select('ad_id, label, amount').eq('account_id', accountId),
      ])

    if (attrErr || dealsErr || spendErr) {
      console.error('[publicidad/ranking] lookup failed:', attrErr ?? dealsErr ?? spendErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    // Captador de Clientes outreach is not advertising.
    const adAttributions = ((attributions ?? []) as RankAttribution[]).filter((a) => a.media_type !== 'prospecting')
    const ranking = buildRanking(adAttributions, (deals ?? []) as DealRow[], (spend ?? []) as AdSpendRow[], {
      now: new Date(),
      from,
      to,
    })
    return NextResponse.json(ranking)
  } catch (err) {
    return toErrorResponse(err)
  }
}
