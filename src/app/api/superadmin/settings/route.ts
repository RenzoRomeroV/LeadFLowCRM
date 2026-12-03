import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  toErrorResponse,
} from '@/lib/auth/account'
import { requirePlatformAdmin, recordPlatformAdminAction } from '@/lib/auth/platform-admin'
import { supabaseAdmin } from '@/lib/auth/admin-client'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')
const DEFAULT_USD_TO_PEN_RATE = 3.8

/**
 * GET/PATCH /api/superadmin/settings  (platform admin only)
 *
 * Today this is just the fixed USD→PEN rate used throughout Consumo —
 * a SuperAdmin-editable constant, never a live feed (per the design
 * doc).
 */
export async function GET() {
  try {
    await requirePlatformAdmin()
    const { data } = await supabaseAdmin().from('platform_settings').select('usd_to_pen_rate').maybeSingle()
    return NextResponse.json({ usdToPenRate: data?.usd_to_pen_rate ?? DEFAULT_USD_TO_PEN_RATE })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/settings GET:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  try {
    const { userId } = await requirePlatformAdmin()
    const body = await request.json().catch(() => null)
    const rate = body && typeof body.usd_to_pen_rate === 'number' ? body.usd_to_pen_rate : null
    if (rate === null || !(rate > 0)) {
      return NextResponse.json({ error: t('superAdmin.exchangeRateInvalid') }, { status: 400 })
    }

    const db = supabaseAdmin()
    const { error } = await db
      .from('platform_settings')
      .update({ usd_to_pen_rate: rate, updated_at: new Date().toISOString() })
      .eq('id', true)
    if (error) {
      console.error('[superadmin/settings] update error:', error)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    await recordPlatformAdminAction({ actorUserId: userId, action: 'update_usd_to_pen_rate', detail: { rate } })

    return NextResponse.json({ usdToPenRate: rate })
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return toErrorResponse(err)
    }
    console.error('Error in superadmin/settings PATCH:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
