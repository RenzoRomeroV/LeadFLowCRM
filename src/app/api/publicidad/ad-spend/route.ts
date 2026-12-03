import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

interface AdSpendBody {
  ad_id?: unknown
  amount?: unknown
  label?: unknown
}

/**
 * PATCH /api/publicidad/ad-spend  (admin+)
 *
 * Manual, cumulative spend per ad — RQ2026-1005 Fase 1 has no real
 * Meta Ads connection yet, so this is the whole "how much did I spend"
 * story until Fase 2. Gated at 'admin' (settings-class write), same
 * tier as pipelines/tags, not 'agent' — entering spend is a business
 * decision, not day-to-day operational work.
 */
export async function PATCH(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const body = (await request.json().catch(() => null)) as AdSpendBody | null
    const adId = typeof body?.ad_id === 'string' ? body.ad_id.trim() : ''
    const amount = typeof body?.amount === 'number' ? body.amount : NaN

    if (!adId) {
      return NextResponse.json({ error: t('publicidad.adIdRequired') }, { status: 400 })
    }
    if (!Number.isFinite(amount) || amount < 0) {
      return NextResponse.json({ error: t('publicidad.spendAmountInvalid') }, { status: 400 })
    }

    const upsertRow: Record<string, unknown> = {
      account_id: accountId,
      ad_id: adId,
      amount,
      updated_at: new Date().toISOString(),
    }
    // Only touch `label` when the caller actually sent one — omitting it
    // from the payload leaves whatever label is already saved alone,
    // rather than an explicit `label: null` clobbering it.
    if (typeof body?.label === 'string') {
      upsertRow.label = body.label.trim() || null
    }

    const { data, error } = await supabase
      .from('ad_spend')
      .upsert(upsertRow, { onConflict: 'account_id,ad_id' })
      .select('ad_id, label, amount')
      .single()

    if (error || !data) {
      console.error('[publicidad/ad-spend] upsert failed:', error)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    return NextResponse.json({ adId: data.ad_id, label: data.label, amount: data.amount })
  } catch (err) {
    return toErrorResponse(err)
  }
}
