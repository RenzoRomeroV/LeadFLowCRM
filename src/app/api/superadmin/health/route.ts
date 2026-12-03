import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  toErrorResponse,
} from '@/lib/auth/account'
import { requirePlatformAdmin } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getPhoneNumberHealth } from '@/lib/whatsapp/meta-api'
import { parseQualityRating, type QualityRating } from '@/lib/whatsapp/phone-health'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

interface AccountHealthRow {
  accountId: string
  accountName: string
  whatsapp: 'connected' | 'disconnected' | 'unavailable'
  displayPhoneNumber: string | null
  quality: QualityRating
  lastAiReplyAt: string | null
  /** Most recent message FROM the customer (not the bot/agent) — "is
   *  anyone even writing to this account". */
  lastInboundMessageAt: string | null
  /** Failed WhatsApp sends in the last 24h — a real signal (messages.status
   *  = 'failed'), not inferred. */
  failedMessageCount24h: number
}

/**
 * GET /api/superadmin/health  (platform admin only)
 *
 * Cross-tenant WhatsApp connectivity + last AI activity per account —
 * the "is this client's LeadFlow actually working" view. Live Meta
 * health calls, one per connected account, run in parallel; a
 * failure on any one account reports that account as 'unavailable'
 * rather than failing the whole request (mirrors the per-account
 * /api/whatsapp/health route this reuses).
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
      console.error('[superadmin/health] accounts lookup failed:', accountsErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    const accountIds = (accounts ?? []).map((a: { id: string }) => a.id)
    if (accountIds.length === 0) {
      return NextResponse.json({ accounts: [] })
    }

    const { data: configs } = await db
      .from('whatsapp_config')
      .select('account_id, phone_number_id, access_token, status')
      .in('account_id', accountIds)
    const configByAccount = new Map<string, { phone_number_id: string; access_token: string; status: string }>()
    for (const c of configs ?? []) {
      configByAccount.set(c.account_id, c)
    }

    const { data: aiLogs } = await db
      .from('ai_usage_log')
      .select('account_id, created_at')
      .in('account_id', accountIds)
      .order('created_at', { ascending: false })
    const lastAiReplyByAccount = new Map<string, string>()
    for (const row of aiLogs ?? []) {
      if (!lastAiReplyByAccount.has(row.account_id)) {
        lastAiReplyByAccount.set(row.account_id, row.created_at)
      }
    }

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

    const result: AccountHealthRow[] = await Promise.all(
      (accounts ?? []).map(async (a: { id: string; name: string }) => {
        const config = configByAccount.get(a.id)

        let lastInboundMessageAt: string | null = null
        let failedMessageCount24h = 0
        try {
          const [lastInboundRes, failedCountRes] = await Promise.all([
            db
              .from('messages')
              .select('created_at, conversations!inner(account_id)')
              .eq('conversations.account_id', a.id)
              .eq('sender_type', 'customer')
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
            db
              .from('messages')
              .select('id, conversations!inner(account_id)', { count: 'exact', head: true })
              .eq('conversations.account_id', a.id)
              .eq('status', 'failed')
              .gte('created_at', since24h),
          ])
          lastInboundMessageAt = lastInboundRes.data?.created_at ?? null
          failedMessageCount24h = failedCountRes.count ?? 0
        } catch (err) {
          console.error(`[superadmin/health] message activity lookup failed for account ${a.id}:`, err)
        }

        const base = {
          accountId: a.id,
          accountName: a.name,
          lastAiReplyAt: lastAiReplyByAccount.get(a.id) ?? null,
          lastInboundMessageAt,
          failedMessageCount24h,
        }
        if (!config || config.status !== 'connected' || !config.phone_number_id) {
          return { ...base, whatsapp: 'disconnected' as const, displayPhoneNumber: null, quality: 'UNKNOWN' as const }
        }
        try {
          const info = await getPhoneNumberHealth({
            phoneNumberId: config.phone_number_id,
            accessToken: decrypt(config.access_token),
          })
          return {
            ...base,
            whatsapp: 'connected' as const,
            displayPhoneNumber: info.display_phone_number ?? null,
            quality: parseQualityRating(info.quality_rating),
          }
        } catch (err) {
          console.error(`[superadmin/health] Meta health check failed for account ${a.id}:`, err)
          return { ...base, whatsapp: 'unavailable' as const, displayPhoneNumber: null, quality: 'UNKNOWN' as const }
        }
      }),
    )

    return NextResponse.json({ accounts: result })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/health GET:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
