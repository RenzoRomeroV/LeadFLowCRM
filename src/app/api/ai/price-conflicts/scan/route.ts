import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { scanPriceConflicts } from '@/lib/prices/scan'

/**
 * POST /api/ai/price-conflicts/scan (admin+): re-escanea precios contradictorios.
 * Respuestas: { open, resolved } | { skipped: 'ai_inactive' | 'not_enabled' | 'cooldown' }
 * | 500 { error: 'scan_failed' }.
 */
export async function POST() {
  try {
    const { accountId } = await requireRole('admin')
    const result = await scanPriceConflicts(supabaseAdmin(), accountId)
    if ('error' in result) return NextResponse.json(result, { status: 500 })
    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
