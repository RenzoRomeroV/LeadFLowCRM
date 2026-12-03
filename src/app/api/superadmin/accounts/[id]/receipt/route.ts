import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  toErrorResponse,
} from '@/lib/auth/account'
import { requirePlatformAdmin, recordPlatformAdminAction } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'
import { sendEmail } from '@/lib/email/resend'
import { breakdownByAccount, type AiUsageLogRow } from '@/lib/superadmin/consumption'
import { buildReceiptEmail } from '@/lib/superadmin/receipt-email'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')
const DEFAULT_USD_TO_PEN_RATE = 3.8

/**
 * POST /api/superadmin/accounts/[id]/receipt  (platform admin only)
 *
 * Emails the account owner an informational breakdown of this
 * period's AI spend — never a real charge (confirmed with the user).
 */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = await requirePlatformAdmin()
    const { id } = await context.params
    const db = supabaseAdmin()

    const { data: account } = await db
      .from('accounts')
      .select('id, name, owner_user_id, monthly_fee_pen')
      .eq('id', id)
      .maybeSingle()
    if (!account) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }

    const { data: ownerProfile } = await db
      .from('profiles')
      .select('email')
      .eq('user_id', account.owner_user_id)
      .maybeSingle()
    if (!ownerProfile?.email) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }

    const { data: logs } = await db
      .from('ai_usage_log')
      .select('account_id, mode, cost_usd, created_at')
      .eq('account_id', id)
    const { data: settings } = await db.from('platform_settings').select('usd_to_pen_rate').maybeSingle()
    const usdToPenRate = settings?.usd_to_pen_rate ?? DEFAULT_USD_TO_PEN_RATE

    const breakdown = breakdownByAccount((logs ?? []) as AiUsageLogRow[]).get(id) ?? {
      chatCostUsd: 0,
      captionCostUsd: 0,
      videoCostUsd: 0,
      imageCostUsd: 0,
      totalCostUsd: 0,
      hasUnpricedCalls: false,
    }

    const { subject, html } = buildReceiptEmail({
      accountName: account.name,
      chatCostPen: breakdown.chatCostUsd * usdToPenRate,
      captionCostPen: breakdown.captionCostUsd * usdToPenRate,
      videoCostPen: breakdown.videoCostUsd * usdToPenRate,
      imageCostPen: breakdown.imageCostUsd * usdToPenRate,
      totalCostPen: breakdown.totalCostUsd * usdToPenRate,
      monthlyFeePen: account.monthly_fee_pen,
    })

    try {
      await sendEmail({ to: ownerProfile.email, subject, html })
    } catch (err) {
      console.error('[superadmin receipt] sendEmail failed:', err)
      return NextResponse.json({ error: t('superAdmin.receiptFailed') }, { status: 502 })
    }

    await recordPlatformAdminAction({
      actorUserId: userId,
      action: 'send_receipt',
      targetAccountId: id,
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin receipt POST:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
