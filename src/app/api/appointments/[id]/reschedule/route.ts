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
import { createEvent, deleteEvent } from '@/lib/google-calendar/google-api'
import { buildRescheduleEmail } from '@/lib/appointments/email-templates'
import { sendEmail } from '@/lib/email/resend'
import { getT } from '@/lib/i18n/translate'
import type { SupabaseClient } from '@supabase/supabase-js'

const t = getT('Api')

export const maxDuration = 30

interface ClaimedAppointmentRow {
  id: string
  client_name: string
  client_email: string
  client_phone: string | null
  reason: string | null
  contact_id: string | null
  google_event_id: string | null
  start_at: string
}

/** Flip the claim back to 'confirmed' — used whenever a step after the
 *  claim fails, so a failed reschedule attempt never leaves the
 *  original appointment stuck in a 'rescheduled' limbo with no new row. */
async function revertClaim(supabase: SupabaseClient, id: string, accountId: string): Promise<void> {
  const { error } = await supabase
    .from('appointments')
    .update({ status: 'confirmed', reschedule_reason: null })
    .eq('id', id)
    .eq('account_id', accountId)
  if (error) {
    console.error('[appointments/reschedule] failed to revert claim — manual fix needed for appointment', id, error)
  }
}

/**
 * PATCH /api/appointments/[id]/reschedule  (agent+)
 * Body: { start_at, duration_minutes, reason }
 *
 * Marks this appointment 'rescheduled' (with the given reason — emailed
 * to the client) and creates a NEW 'confirmed' row for the new time,
 * linked via rescheduled_to_id. Keeping the old row instead of
 * overwriting it is what makes "rescheduled" a real, queryable history
 * instead of LeadFlow's cancel+rebook-with-sentinel-text hack.
 *
 * Ordering is deliberate (review findings I1/I2/I3): the status flip is
 * an ATOMIC conditional UPDATE (`status='confirmed' → 'rescheduled'`)
 * claimed FIRST, so two concurrent reschedule attempts (or a reschedule
 * racing a concurrent cancel) can't both proceed — only one UPDATE
 * actually matches `status = 'confirmed'`. The new Google event is
 * created BEFORE the old one is deleted, so a failure never leaves the
 * client already told (via Google's own cancellation email) that their
 * appointment is gone while nothing new was actually booked. Any
 * failure after the claim reverts it back to 'confirmed' so the
 * customer isn't left in limbo and a retry is safe.
 */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const { id } = await context.params

    const limit = checkRateLimit(`appointments-write:${userId}`, RATE_LIMITS.appointmentWrite)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }
    const startAt = typeof body.start_at === 'string' ? body.start_at : ''
    const durationMinutes = typeof body.duration_minutes === 'number' ? body.duration_minutes : NaN
    const reason = typeof body.reason === 'string' ? body.reason : undefined

    const reasonValidation = validateReason(reason)
    if (!reasonValidation.valid) {
      return NextResponse.json({ error: t(`appointments.${reasonValidation.error}`) }, { status: 400 })
    }
    // validateReason already confirmed this is a non-empty string.
    const confirmedReason: string = reason!
    if (Number.isNaN(new Date(startAt).getTime())) {
      return NextResponse.json({ error: t('appointments.startAtInvalid') }, { status: 400 })
    }
    if (!(durationMinutes > 0)) {
      return NextResponse.json({ error: t('appointments.durationPositive') }, { status: 400 })
    }

    const endAt = new Date(new Date(startAt).getTime() + durationMinutes * 60_000).toISOString()

    const { data: conflicting } = await supabase
      .from('appointments')
      .select('id')
      .eq('account_id', accountId)
      .eq('status', 'confirmed')
      .neq('id', id)
      .lt('start_at', endAt)
      .gt('end_at', startAt)
      .limit(1)
    if (conflicting && conflicting.length > 0) {
      return NextResponse.json({ error: t('appointments.slotConflict'), code: 'slot_conflict' }, { status: 409 })
    }

    // Atomic claim: only an appointment that is STILL 'confirmed' at the
    // moment of this UPDATE gets flipped — a concurrent reschedule/cancel
    // attempt on the same row loses this race cleanly instead of both
    // proceeding.
    const { data: claimedRows, error: claimErr } = await supabase
      .from('appointments')
      .update({ status: 'rescheduled', reschedule_reason: confirmedReason })
      .eq('id', id)
      .eq('account_id', accountId)
      .eq('status', 'confirmed')
      .select('id, client_name, client_email, client_phone, reason, contact_id, google_event_id, start_at')
    if (claimErr) {
      console.error('[appointments/reschedule] claim error:', claimErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }
    if (!claimedRows || claimedRows.length === 0) {
      return NextResponse.json({ error: t('appointments.notReschedulable') }, { status: 400 })
    }
    const existing = claimedRows[0] as ClaimedAppointmentRow

    const access = await getGoogleCalendarAccess(supabase, accountId)
    if (!access) {
      await revertClaim(supabase, id, accountId)
      return NextResponse.json(
        { error: t('appointments.googleNotConnected'), code: 'google_not_connected' },
        { status: 400 },
      )
    }

    let newEventId: string | null = null
    let newMeetLink: string | null = null
    try {
      const result = await createEvent({
        accessToken: access.accessToken,
        calendarId: access.calendarId,
        summary: t('appointments.eventSummary', { name: existing.client_name }),
        description: existing.reason ?? undefined,
        startIso: startAt,
        endIso: endAt,
        timezone: access.timezone,
        attendeeEmail: existing.client_email,
      })
      newEventId = result.eventId
      newMeetLink = result.meetLink
    } catch (err) {
      console.error('[appointments/reschedule] failed to create new Google event:', err)
      await revertClaim(supabase, id, accountId)
      return NextResponse.json({ error: t('appointments.googleEventFailed') }, { status: 502 })
    }

    const { data: newRowData, error: insertErr } = await supabase
      .from('appointments')
      .insert({
        account_id: accountId,
        contact_id: existing.contact_id,
        client_name: existing.client_name,
        client_email: existing.client_email,
        client_phone: existing.client_phone,
        reason: existing.reason,
        start_at: startAt,
        end_at: endAt,
        status: 'confirmed',
        google_event_id: newEventId,
        meet_link: newMeetLink,
        created_by: userId,
      })
      .select('id')
    if (insertErr || !newRowData || newRowData.length === 0) {
      console.error('[appointments/reschedule] insert error:', insertErr)
      try {
        await deleteEvent({ accessToken: access.accessToken, calendarId: access.calendarId, eventId: newEventId! })
      } catch (cleanupErr) {
        console.error('[appointments/reschedule] cleanup of orphaned new event also failed:', cleanupErr)
      }
      await revertClaim(supabase, id, accountId)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }
    const newId = newRowData[0]!.id as string

    const { error: linkErr } = await supabase
      .from('appointments')
      .update({ rescheduled_to_id: newId })
      .eq('id', id)
      .eq('account_id', accountId)
    if (linkErr) {
      // The new appointment is already live and correct — this is only
      // the backlink on the old row, so log it rather than failing a
      // request whose actual booking already succeeded.
      console.error('[appointments/reschedule] failed to link old row to new row:', linkErr)
    }

    // Only delete the OLD Google event now that the new appointment is
    // durably booked — best-effort: a stale duplicate calendar entry is
    // a much smaller problem than a lost/duplicated booking.
    if (existing.google_event_id) {
      try {
        await deleteEvent({
          accessToken: access.accessToken,
          calendarId: access.calendarId,
          eventId: existing.google_event_id,
        })
      } catch (err) {
        console.error('[appointments/reschedule] failed to delete old Google event (non-fatal):', err)
      }
    }

    // Best-effort — the reschedule itself already succeeded (Google +
    // DB are consistent); a failed notification email must not turn a
    // successful reschedule into an error response.
    try {
      const { subject, html } = buildRescheduleEmail({
        clientName: existing.client_name,
        oldStartIso: existing.start_at,
        newStartIso: startAt,
        reason: confirmedReason,
        timezone: access.timezone,
      })
      await sendEmail({ to: existing.client_email, subject, html })
    } catch (err) {
      console.error('[appointments/reschedule] notification email failed:', err)
    }

    return NextResponse.json({ id: newId, meet_link: newMeetLink })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in appointments/reschedule PATCH:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
