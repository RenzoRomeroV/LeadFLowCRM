import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  toErrorResponse,
} from '@/lib/auth/account'
import { requirePlatformAdmin } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'
import { breakdownByAccount, type AiUsageLogRow } from '@/lib/superadmin/consumption'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const DEFAULT_USD_TO_PEN_RATE = 3.8

/**
 * GET /api/superadmin/consumption  (platform admin only)
 *
 * Per-account AI cost (chat/caption/video/image) converted to soles
 * against each account's monthly quota — margin as a REPORTING metric
 * only (confirmed with the user: the service is never cut off
 * automatically for exceeding it).
 */
export async function GET() {
  try {
    await requirePlatformAdmin()
    const db = supabaseAdmin()

    const { data: accounts, error: accountsErr } = await db
      .from('accounts')
      .select('id, name, monthly_fee_pen')
      .order('created_at', { ascending: false })
    if (accountsErr) {
      console.error('[superadmin/consumption] accounts lookup failed:', accountsErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    const accountRows = (accounts ?? []) as { id: string; name: string; monthly_fee_pen: number }[]
    const accountIds = accountRows.map((a) => a.id)

    const { data: logs } = accountIds.length
      ? await db.from('ai_usage_log').select('account_id, mode, cost_usd, created_at').in('account_id', accountIds)
      : { data: [] as AiUsageLogRow[] }

    const { data: settings } = await db.from('platform_settings').select('usd_to_pen_rate').maybeSingle()
    const usdToPenRate = settings?.usd_to_pen_rate ?? DEFAULT_USD_TO_PEN_RATE

    const breakdowns = breakdownByAccount((logs ?? []) as AiUsageLogRow[])

    const result = accountRows.map((a) => {
      const b = breakdowns.get(a.id) ?? {
        chatCostUsd: 0,
        captionCostUsd: 0,
        videoCostUsd: 0,
        imageCostUsd: 0,
        totalCostUsd: 0,
        hasUnpricedCalls: false,
      }
      const totalCostPen = b.totalCostUsd * usdToPenRate
      return {
        accountId: a.id,
        accountName: a.name,
        monthlyFeePen: a.monthly_fee_pen,
        chatCostUsd: b.chatCostUsd,
        captionCostUsd: b.captionCostUsd,
        videoCostUsd: b.videoCostUsd,
        imageCostUsd: b.imageCostUsd,
        totalCostUsd: b.totalCostUsd,
        totalCostPen,
        marginPen: a.monthly_fee_pen - totalCostPen,
        hasUnpricedCalls: b.hasUnpricedCalls,
      }
    })

    return NextResponse.json({ accounts: result, usdToPenRate })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/consumption GET:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
