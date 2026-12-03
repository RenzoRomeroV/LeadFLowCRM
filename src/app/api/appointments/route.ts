import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { validateAppointment } from '@/lib/appointments/validate-appointment'
import { getGoogleCalendarAccess } from '@/lib/google-calendar/get-access'
import { createEvent } from '@/lib/google-calendar/google-api'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

// Google Calendar event creation needs headroom above a typical
// serverless default.
export const maxDuration = 30

/**
 * GET /api/appointments?from=&to=  (agent+)
 * List appointments whose window overlaps [from, to) — used by the
 * Calendario week/list views. Both params are required ISO timestamps.
 */
export async function GET(request: Request) {
  try {
    // Read-only — 'viewer' per this project's role tiering (see
    // src/lib/auth/roles.ts), not 'agent'.
    const { supabase, accountId, userId } = await requireRole('viewer')

    const limit = checkRateLimit(`appointments-list:${userId}`, RATE_LIMITS.socialInsights)
    if (!limit.success) return rateLimitResponse(limit)

    const url = new URL(request.url)
    const from = url.searchParams.get('from')
    const to = url.searchParams.get('to')
    if (!from || !to || Number.isNaN(new Date(from).getTime()) || Number.isNaN(new Date(to).getTime())) {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('appointments')
      .select(
        'id, contact_id, client_name, client_email, client_phone, reason, start_at, end_at, status, google_event_id, meet_link, reschedule_reason, cancel_reason, rescheduled_to_id',
      )
      .eq('account_id', accountId)
      .lt('start_at', to)
      .gt('end_at', from)
      .order('start_at', { ascending: true })
    if (error) {
      console.error('[appointments GET] list error:', error)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    return NextResponse.json({ appointments: data ?? [] })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in appointments GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * POST /api/appointments  (agent+)
 * Manual booking: { client_name, client_email, client_phone?, reason?,
 * start_at (ISO), duration_minutes }. Requires Google Calendar to be
 * connected — the invite email the client needs to accept comes from
 * Google's own native attendee invite (sendUpdates=all on event
 * creation), not a custom email this app sends, so without a
 * connection there's no way to actually deliver it yet.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const limit = checkRateLimit(`appointments-write:${userId}`, RATE_LIMITS.appointmentWrite)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }

    const clientName = typeof body.client_name === 'string' ? body.client_name : ''
    const clientEmail = typeof body.client_email === 'string' ? body.client_email : ''
    const clientPhone = typeof body.client_phone === 'string' ? body.client_phone.trim() || null : null
    const reason = typeof body.reason === 'string' ? body.reason.trim() || null : null
    const startAt = typeof body.start_at === 'string' ? body.start_at : ''
    const durationMinutes = typeof body.duration_minutes === 'number' ? body.duration_minutes : NaN

    const validation = validateAppointment({
      clientName,
      clientEmail,
      startAt,
      durationMinutes,
    })
    if (!validation.valid) {
      return NextResponse.json({ error: t(`appointments.${validation.error}`) }, { status: 400 })
    }
    if (new Date(startAt).getTime() < Date.now()) {
      return NextResponse.json({ error: t('appointments.startAtPast') }, { status: 400 })
    }

    const access = await getGoogleCalendarAccess(supabase, accountId)
    if (!access) {
      return NextResponse.json(
        { error: t('appointments.googleNotConnected'), code: 'google_not_connected' },
        { status: 400 },
      )
    }

    const endAt = new Date(new Date(startAt).getTime() + durationMinutes * 60_000).toISOString()

    const { data: conflicting } = await supabase
      .from('appointments')
      .select('id')
      .eq('account_id', accountId)
      .eq('status', 'confirmed')
      .lt('start_at', endAt)
      .gt('end_at', startAt)
      .limit(1)
    if (conflicting && conflicting.length > 0) {
      return NextResponse.json({ error: t('appointments.slotConflict'), code: 'slot_conflict' }, { status: 409 })
    }

    let googleEventId: string | null = null
    let meetLink: string | null = null
    try {
      const result = await createEvent({
        accessToken: access.accessToken,
        calendarId: access.calendarId,
        summary: t('appointments.eventSummary', { name: clientName }),
        description: reason ?? undefined,
        startIso: startAt,
        endIso: endAt,
        timezone: access.timezone,
        attendeeEmail: clientEmail,
      })
      googleEventId = result.eventId
      meetLink = result.meetLink
    } catch (err) {
      console.error('[appointments POST] Google event creation failed:', err)
      return NextResponse.json({ error: t('appointments.googleEventFailed') }, { status: 502 })
    }

    const { data, error } = await supabase
      .from('appointments')
      .insert({
        account_id: accountId,
        client_name: clientName.trim(),
        client_email: clientEmail.trim(),
        client_phone: clientPhone,
        reason,
        start_at: startAt,
        end_at: endAt,
        status: 'confirmed',
        google_event_id: googleEventId,
        meet_link: meetLink,
        created_by: userId,
      })
      .select('id')
    if (error || !data || data.length === 0) {
      console.error('[appointments POST] insert error:', error)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }

    return NextResponse.json({ id: data[0]!.id, meet_link: meetLink })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in appointments POST:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
