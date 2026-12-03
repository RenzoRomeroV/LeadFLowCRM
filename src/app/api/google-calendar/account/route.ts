import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

interface GoogleCalendarAccountRow {
  google_email: string
  active: boolean
  timezone: string
  work_days: number[]
  open_time: string
  close_time: string
  slot_duration_minutes: number
}

export async function GET() {
  try {
    const { supabase, userId } = await requireRole('admin')

    const limit = checkRateLimit(`google-account:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const { data, error } = await supabase
      .from('google_calendar_accounts')
      .select('google_email, active, timezone, work_days, open_time, close_time, slot_duration_minutes')
      .maybeSingle()
    if (error) {
      console.error('Error loading google_calendar_accounts:', error)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
    return NextResponse.json({ account: (data as GoogleCalendarAccountRow | null) ?? null })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in google-calendar account GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE() {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`google-account:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const { error } = await supabase.from('google_calendar_accounts').delete().eq('account_id', accountId)
    if (error) {
      console.error('Error deleting google_calendar_accounts row:', error)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in google-calendar account DELETE:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
