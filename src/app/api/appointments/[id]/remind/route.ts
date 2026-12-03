import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getGoogleCalendarAccess } from '@/lib/google-calendar/get-access'
import { buildReminderEmail } from '@/lib/appointments/email-templates'
import { sendEmail } from '@/lib/email/resend'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const DEFAULT_TIMEZONE = 'America/Lima'

interface AppointmentRow {
  client_name: string
  client_email: string
  start_at: string
  status: string
  meet_link: string | null
}

/**
 * PATCH /api/appointments/[id]/remind  (agent+)
 * Sends a reminder email for a still-confirmed appointment.
 */
export async function PATCH(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const { id } = await context.params

    const limit = checkRateLimit(`appointments-write:${userId}`, RATE_LIMITS.appointmentWrite)
    if (!limit.success) return rateLimitResponse(limit)

    const { data: existingData, error: loadErr } = await supabase
      .from('appointments')
      .select('client_name, client_email, start_at, status, meet_link')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (loadErr) {
      console.error('[appointments/remind] lookup error:', loadErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }
    const existing = existingData as AppointmentRow | null
    if (!existing) {
      return NextResponse.json({ error: t('common.notFound') }, { status: 404 })
    }
    if (existing.status !== 'confirmed') {
      return NextResponse.json({ error: t('appointments.notRemindable') }, { status: 400 })
    }

    // Wrapped in its own try/catch (review finding I4/M1): a revoked
    // refresh token must not block sending a reminder email — only the
    // timezone used to format it falls back to the default.
    let access: Awaited<ReturnType<typeof getGoogleCalendarAccess>> = null
    try {
      access = await getGoogleCalendarAccess(supabase, accountId)
    } catch (err) {
      console.error('[appointments/remind] failed to load Google access (continuing):', err)
    }
    try {
      const { subject, html } = buildReminderEmail({
        clientName: existing.client_name,
        startIso: existing.start_at,
        timezone: access?.timezone ?? DEFAULT_TIMEZONE,
        meetLink: existing.meet_link,
      })
      await sendEmail({ to: existing.client_email, subject, html })
    } catch (err) {
      console.error('[appointments/remind] email failed:', err)
      return NextResponse.json({ error: t('appointments.emailFailed') }, { status: 502 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in appointments/remind PATCH:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
