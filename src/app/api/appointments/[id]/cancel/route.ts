import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { validateReason } from '@/lib/appointments/validate-appointment'
import { getGoogleCalendarAccess } from '@/lib/google-calendar/get-access'
import { deleteEvent } from '@/lib/google-calendar/google-api'
import { buildCancelEmail } from '@/lib/appointments/email-templates'
import { sendEmail } from '@/lib/email/resend'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export const maxDuration = 30

// Formatting fallback only (the business disconnected Google but the
// appointment still needs a readable cancellation email) — matches the
// google_calendar_accounts table's own column default.
const DEFAULT_TIMEZONE = 'America/Lima'

interface ClaimedAppointmentRow {
  id: string
  client_name: string
  client_email: string
  reason: string | null
  start_at: string
  google_event_id: string | null
}

/**
 * PATCH /api/appointments/[id]/cancel  (agent+)
 * Body: { reason }
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const { id } = await context.params

    const limit = checkRateLimit(`appointments-write:${userId}`, RATE_LIMITS.appointmentWrite)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    const reason = body && typeof body.reason === 'string' ? body.reason : undefined
    const reasonValidation = validateReason(reason)
    if (!reasonValidation.valid) {
      return NextResponse.json({ error: t(`appointments.${reasonValidation.error}`) }, { status: 400 })
    }
    // validateReason already confirmed this is a non-empty string.
    const confirmedReason: string = reason!

    // Atomic claim (review finding I3, shared with reschedule): only an
    // appointment that is STILL 'confirmed' at the moment of this UPDATE
    // gets cancelled — a concurrent reschedule/cancel on the same row
    // loses this race cleanly instead of both proceeding.
    const { data: claimedRows, error: claimErr } = await supabase
      .from('appointments')
      .update({ status: 'cancelled', cancel_reason: confirmedReason })
      .eq('id', id)
      .eq('account_id', accountId)
      .eq('status', 'confirmed')
      .select('id, client_name, client_email, reason, start_at, google_event_id')
    if (claimErr) {
      console.error('[appointments/cancel] claim error:', claimErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }
    if (!claimedRows || claimedRows.length === 0) {
      return NextResponse.json({ error: t('appointments.notCancellable') }, { status: 400 })
    }
    const existing = claimedRows[0] as ClaimedAppointmentRow

    // Loaded once regardless of whether there's a Google event to
    // delete — also supplies the timezone for the cancellation email
    // below. Wrapped in its own try/catch (review finding I4, shared
    // with Fase C+D's M1): a revoked/expired refresh token or a
    // transient Google outage must not hard-fail cancelling an
    // appointment the business has already committed to cancelling
    // locally — it only means the timezone falls back to the default
    // and, if there was a live event, it can't be auto-removed this time.
    let access: Awaited<ReturnType<typeof getGoogleCalendarAccess>> = null
    try {
      access = await getGoogleCalendarAccess(supabase, accountId)
    } catch (err) {
      console.error('[appointments/cancel] failed to load Google access (continuing):', err)
    }

    // Whether the live Google event was actually removed — surfaced to
    // the UI (review finding M4) so a cancellation that leaves a stale
    // event on the calendar (no connection, a different reconnected
    // account, a Google error) isn't indistinguishable from a clean one.
    let googleEventRemoved = true
    if (existing.google_event_id) {
      if (access) {
        try {
          await deleteEvent({
            accessToken: access.accessToken,
            calendarId: access.calendarId,
            eventId: existing.google_event_id,
          })
        } catch (err) {
          console.error('[appointments/cancel] failed to delete Google event (non-fatal):', err)
          googleEventRemoved = false
        }
      } else {
        // No Google connection anymore: the local cancellation already
        // succeeded — an orphaned Google event the business can no
        // longer reach via this app is a lesser problem than refusing to
        // record a cancellation the client already asked for.
        googleEventRemoved = false
      }
    }

    // Best-effort — the cancellation itself already succeeded.
    try {
      const { subject, html } = buildCancelEmail({
        clientName: existing.client_name,
        startIso: existing.start_at,
        reason: confirmedReason,
        timezone: access?.timezone ?? DEFAULT_TIMEZONE,
      })
      await sendEmail({ to: existing.client_email, subject, html })
    } catch (err) {
      console.error('[appointments/cancel] notification email failed:', err)
    }

    return NextResponse.json({ success: true, google_event_removed: googleEventRemoved })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in appointments/cancel PATCH:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
