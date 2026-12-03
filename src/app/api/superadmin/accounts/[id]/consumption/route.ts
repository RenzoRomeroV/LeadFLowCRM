import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  toErrorResponse,
} from '@/lib/auth/account'
import { requirePlatformAdmin } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'

const MAX_CALLS = 200

interface UsageLogRow {
  id: string
  mode: string
  provider: string
  model: string
  cost_usd: number | null
  created_at: string
}

/**
 * GET /api/superadmin/accounts/[id]/consumption  (platform admin only)
 *
 * Itemized AI calls for one account — the Consumo module's "Detalle"
 * drill-down. Newest first, capped at 200 rows (this is a diagnostic
 * view, not a billing export).
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requirePlatformAdmin()
    const { id } = await context.params
    const db = supabaseAdmin()

    const { data, error } = await db
      .from('ai_usage_log')
      .select('id, mode, provider, model, cost_usd, created_at')
      .eq('account_id', id)
      .order('created_at', { ascending: false })
      .limit(MAX_CALLS)

    if (error) {
      console.error('[superadmin account consumption] list error:', error)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }

    const calls = ((data ?? []) as UsageLogRow[]).map((r) => ({
      id: r.id,
      mode: r.mode,
      provider: r.provider,
      model: r.model,
      costUsd: r.cost_usd,
      createdAt: r.created_at,
    }))

    return NextResponse.json({ calls })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin account consumption GET:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
