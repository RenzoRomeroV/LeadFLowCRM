import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { validateAvailability } from '@/lib/google-calendar/validate-availability'
import { normalizeTimezone } from '@/lib/google-calendar/normalize-timezone'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export async function PUT(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`google-availability:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }

    const timezone = typeof body.timezone === 'string' ? body.timezone.trim() : ''
    // Never silently drop a malformed entry (e.g. "1" or 1.5) — pass it
    // through as-is so validateAvailability's integer/range check
    // rejects the WHOLE request instead of quietly booking the account
    // with fewer work days than the admin actually submitted.
    const workDays: number[] = Array.isArray(body.work_days) ? body.work_days : []
    const openTime = typeof body.open_time === 'string' ? body.open_time : ''
    const closeTime = typeof body.close_time === 'string' ? body.close_time : ''
    const slotDurationMinutes =
      typeof body.slot_duration_minutes === 'number' ? body.slot_duration_minutes : NaN

    const validation = validateAvailability({
      timezone,
      workDays,
      openTime,
      closeTime,
      slotDurationMinutes,
    })
    if (!validation.valid) {
      return NextResponse.json({ error: t(`googleCalendar.${validation.error}`) }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('google_calendar_accounts')
      .update({
        timezone: normalizeTimezone(timezone),
        work_days: workDays,
        open_time: openTime,
        close_time: closeTime,
        slot_duration_minutes: slotDurationMinutes,
      })
      .eq('account_id', accountId)
      .select('account_id')
    if (error) {
      console.error('Error updating google_calendar_accounts availability:', error)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
    if (!data || data.length === 0) {
      // Empty data with no error means there's no connected Google
      // account for this account yet — RLS silently no-ops the UPDATE
      // rather than erroring, same PostgREST behavior as everywhere
      // else in this project.
      return NextResponse.json({ error: t('googleCalendar.notConnected') }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in google-calendar availability PUT:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
