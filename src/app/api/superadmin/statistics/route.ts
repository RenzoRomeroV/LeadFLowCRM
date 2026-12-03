import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  toErrorResponse,
} from '@/lib/auth/account'
import { requirePlatformAdmin } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * GET /api/superadmin/statistics  (platform admin only)
 *
 * Cross-account activity ranking — messages sent, contacts (leads)
 * captured, and deals won ("venta" = deals.status = 'won'). Sorted by
 * message count, the single best proxy for "most active account".
 *
 * Uses `count: 'exact', head: true` per account rather than fetching
 * and bucketing full rows in JS (how Consumo does its cost rollup) —
 * messages especially can run into the thousands per account, past
 * PostgREST's default row cap, so a head-count is the only version
 * of this that stays correct as an account grows.
 */
export async function GET() {
  try {
    await requirePlatformAdmin()
    const db = supabaseAdmin()

    const { data: accounts, error: accountsErr } = await db
      .from('accounts')
      .select('id, name')
      .order('created_at', { ascending: false })
    if (accountsErr) {
      console.error('[superadmin/statistics] accounts lookup failed:', accountsErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    const accountRows = (accounts ?? []) as { id: string; name: string }[]

    const result = await Promise.all(
      accountRows.map(async (a) => {
        const [messagesRes, contactsRes, wonDealsRes] = await Promise.all([
          db
            .from('messages')
            .select('id, conversations!inner(account_id)', { count: 'exact', head: true })
            .eq('conversations.account_id', a.id),
          db.from('contacts').select('id', { count: 'exact', head: true }).eq('account_id', a.id),
          db
            .from('deals')
            .select('id', { count: 'exact', head: true })
            .eq('account_id', a.id)
            .eq('status', 'won'),
        ])
        return {
          accountId: a.id,
          accountName: a.name,
          messageCount: messagesRes.count ?? 0,
          contactCount: contactsRes.count ?? 0,
          wonDealsCount: wonDealsRes.count ?? 0,
        }
      }),
    )

    result.sort((a, b) => b.messageCount - a.messageCount)

    return NextResponse.json({ accounts: result })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/statistics GET:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
