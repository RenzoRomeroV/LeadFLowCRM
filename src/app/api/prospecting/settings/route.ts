import { NextResponse } from 'next/server'
import { ForbiddenError, UnauthorizedError, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireProspecting } from '@/lib/prospecting/access'
import { DEFAULT_PACING } from '@/lib/prospecting/schedule'

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

function hhmm(v: unknown): string {
  return typeof v === 'string' ? v.slice(0, 5) : ''
}

/**
 * GET/PUT /api/prospecting/settings — the account's sending pace (it is one
 * WhatsApp number, so one pace for all campaigns) and the automatic pause.
 */
export async function GET() {
  try {
    const ctx = await requireProspecting('viewer')
    const { data } = await supabaseAdmin()
      .from('prospecting_settings')
      .select('*')
      .eq('account_id', ctx.accountId)
      .maybeSingle()
    const row = (data ?? {}) as Record<string, unknown>
    return NextResponse.json({
      interval_minutes: (row.interval_minutes as number) ?? DEFAULT_PACING.interval_minutes,
      daily_limit: (row.daily_limit as number) ?? DEFAULT_PACING.daily_limit,
      window_start: hhmm(row.window_start) || DEFAULT_PACING.window_start,
      window_end: hhmm(row.window_end) || DEFAULT_PACING.window_end,
      window_days: (row.window_days as number[]) ?? DEFAULT_PACING.window_days,
      timezone: (row.timezone as string) ?? DEFAULT_PACING.timezone,
      paused_reason: (row.paused_reason as string) ?? null,
      paused_at: (row.paused_at as string) ?? null,
      last_quality: (row.last_quality as string) ?? null,
      last_quality_checked_at: (row.last_quality_checked_at as string) ?? null,
      last_sent_at: (row.last_sent_at as string) ?? null,
    })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting settings GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireProspecting('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const now = new Date().toISOString()
    let row: Record<string, unknown>

    if (body?.resume === true) {
      // Fresh start: the rejection rate only counts sends after this resume
      // (else an opt_out_rate pause comes right back on the next tick).
      row = {
        account_id: ctx.accountId,
        paused_reason: null,
        paused_at: null,
        consecutive_failures: 0,
        rate_check_since: now,
        updated_at: now,
      }
    } else {
      const interval = Number(body?.interval_minutes)
      const daily = Number(body?.daily_limit)
      const start = body?.window_start
      const end = body?.window_end
      const days = Array.isArray(body?.window_days)
        ? [...new Set((body!.window_days as unknown[]).map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
        : []
      const valid =
        Number.isInteger(interval) &&
        interval >= 3 &&
        interval <= 60 &&
        Number.isInteger(daily) &&
        daily >= 1 &&
        daily <= 200 &&
        typeof start === 'string' &&
        typeof end === 'string' &&
        HHMM.test(start) &&
        HHMM.test(end) &&
        start < end &&
        days.length > 0
      if (!valid) return NextResponse.json({ error: 'invalid_input' }, { status: 400 })
      row = {
        account_id: ctx.accountId,
        interval_minutes: interval,
        daily_limit: daily,
        window_start: start,
        window_end: end,
        window_days: days.sort(),
        updated_at: now,
      }
    }

    const { error } = await supabaseAdmin().from('prospecting_settings').upsert(row, { onConflict: 'account_id' })
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) return toErrorResponse(error)
    console.error('Error in prospecting settings PUT:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
