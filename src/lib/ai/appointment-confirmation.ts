import type { SupabaseClient } from '@supabase/supabase-js'
import { getGoogleCalendarAccess } from '@/lib/google-calendar/get-access'
import { createEvent, deleteEvent, queryFreeBusy } from '@/lib/google-calendar/google-api'
import { isSlotAvailable } from './availability'
import { engineSendText } from '@/lib/flows/meta-send'
import { moveDealsOnAppointment } from '@/lib/pipelines/auto-deal'

// Every button id this app sends carries a per-proposal nonce
// (`<prefix><uuid>`) instead of a bare literal — see
// tryProposeAppointment in auto-reply.ts. Matching + claiming by that
// exact nonce (not just by conversation id) is what makes a stale or
// duplicate tap a safe no-op instead of silently confirming whatever
// draft happens to be pending right now (review finding I1/I8).
export const APPOINTMENT_CONFIRM_PREFIX = 'appointment_confirm:'
export const APPOINTMENT_CHANGE_PREFIX = 'appointment_change:'

interface PendingAppointment {
  id: string
  clientName: string
  clientEmail: string
  reason: string
  startIso: string
  endIso: string
  createdAt: string
}

interface ConversationRow {
  pending_appointment: PendingAppointment | null
}

export interface HandleAppointmentReplyArgs {
  accountId: string
  conversationId: string
  contactId: string
  configOwnerUserId: string
  buttonId: string
}

const GENERIC_FAILURE_TEXT =
  'No pudimos confirmar tu cita automáticamente. Un asesor te escribirá en breve.'

/**
 * Handle a tap on the "Confirmar asistencia"/"Cambiar datos" buttons
 * sent by `tryProposeAppointment` in auto-reply.ts (RQ2026-1002 Fase
 * D). Owns its own try/catch and never throws — called from the
 * webhook handler, which must always ack 200 to Meta regardless.
 */
export async function handleAppointmentConfirmationReply(
  db: SupabaseClient,
  args: HandleAppointmentReplyArgs,
): Promise<void> {
  const { accountId, conversationId, contactId, configOwnerUserId, buttonId } = args
  const ids = { accountId, configOwnerUserId, conversationId, contactId }
  try {
    const isConfirm = buttonId.startsWith(APPOINTMENT_CONFIRM_PREFIX)
    const isChange = buttonId.startsWith(APPOINTMENT_CHANGE_PREFIX)
    if (!isConfirm && !isChange) return
    const nonce = buttonId.slice(
      isConfirm ? APPOINTMENT_CONFIRM_PREFIX.length : APPOINTMENT_CHANGE_PREFIX.length,
    )
    if (!nonce) return

    const { data, error } = await db
      .from('conversations')
      .select('pending_appointment')
      .eq('id', conversationId)
      .maybeSingle()
    if (error || !data) return
    const pending = (data as ConversationRow).pending_appointment
    // No draft, or it belongs to a different proposal than the one this
    // exact button was sent for (overwritten by a newer proposal, or
    // already handled) — stale tap, nothing to do.
    if (!pending || pending.id !== nonce) return

    // Atomically claim the draft before acting on it: a double-tap, or
    // Meta redelivering the SAME tap under a different message.id (the
    // webhook's own message-level dedup doesn't catch that), races this
    // same read. Whichever caller's UPDATE actually matches
    // `pending_appointment->>id = nonce` wins the claim; the other finds
    // the row already cleared and backs off instead of creating a
    // second Google event/appointment row for one real confirmation.
    const { data: claimedRows, error: claimErr } = await db
      .from('conversations')
      .update({ pending_appointment: null })
      .eq('id', conversationId)
      .eq('pending_appointment->>id', nonce)
      .select('id')
    if (claimErr || !claimedRows || claimedRows.length === 0) return

    if (isChange) {
      await sendCustomerText(
        db,
        ids,
        '¿Qué datos quieres cambiar? Cuéntame el nombre, correo, o la fecha/hora que prefieres y seguimos desde ahí.',
      )
      return
    }

    let access
    try {
      access = await getGoogleCalendarAccess(db, accountId)
    } catch (err) {
      console.error('[appointment-confirmation] failed to load Google access:', err)
      await sendCustomerText(db, ids, GENERIC_FAILURE_TEXT)
      return
    }
    if (!access) {
      await sendCustomerText(db, ids, GENERIC_FAILURE_TEXT)
      return
    }

    // Re-check right before creating the real event — the slot the
    // model proposed may no longer be free by the time the customer
    // actually taps confirm (same anti-race reasoning as LeadFlow's own
    // double freebusy check before booking).
    const busy = await queryFreeBusy({
      accessToken: access.accessToken,
      calendarId: access.calendarId,
      timeMinIso: pending.startIso,
      timeMaxIso: pending.endIso,
    })
    const stillAvailable = isSlotAvailable(
      {
        timezone: access.timezone,
        workDays: access.workDays,
        openTime: access.openTime,
        closeTime: access.closeTime,
        slotDurationMinutes: access.slotDurationMinutes,
      },
      busy,
      pending.startIso,
      pending.endIso,
      new Date(),
    )
    if (!stillAvailable) {
      await sendCustomerText(
        db,
        ids,
        'Lo sentimos, ese horario ya no está disponible. ¿Quieres que busquemos otro?',
      )
      return
    }

    let event
    try {
      event = await createEvent({
        accessToken: access.accessToken,
        calendarId: access.calendarId,
        summary: `Cita: ${pending.clientName}`,
        description: pending.reason,
        startIso: pending.startIso,
        endIso: pending.endIso,
        timezone: access.timezone,
        attendeeEmail: pending.clientEmail,
      })
    } catch (err) {
      console.error('[appointment-confirmation] failed to create Google event:', err)
      await sendCustomerText(db, ids, GENERIC_FAILURE_TEXT)
      return
    }

    const { data: contact } = await db.from('contacts').select('phone').eq('id', contactId).maybeSingle()

    const { error: insertErr } = await db.from('appointments').insert({
      account_id: accountId,
      contact_id: contactId,
      client_name: pending.clientName,
      client_email: pending.clientEmail,
      client_phone: (contact as { phone?: string } | null)?.phone ?? null,
      reason: pending.reason,
      start_at: pending.startIso,
      end_at: pending.endIso,
      status: 'confirmed',
      google_event_id: event.eventId,
      meet_link: event.meetLink,
      created_by: null,
    })
    if (insertErr) {
      console.error(
        '[appointment-confirmation] failed to insert appointment row — rolling back the Google event:',
        insertErr,
      )
      try {
        await deleteEvent({
          accessToken: access.accessToken,
          calendarId: access.calendarId,
          eventId: event.eventId,
        })
      } catch (cleanupErr) {
        console.error(
          '[appointment-confirmation] rollback delete also failed — manual cleanup needed for event',
          event.eventId,
          cleanupErr,
        )
      }
      await sendCustomerText(
        db,
        ids,
        'Tuvimos un problema registrando tu cita. Un asesor te escribirá en breve para confirmarla.',
      )
      return
    }

    const when = new Intl.DateTimeFormat('es', {
      timeZone: access.timezone,
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(new Date(pending.startIso))
    const meetLine = event.meetLink ? `\nGoogle Meet: ${event.meetLink}` : ''
    await sendCustomerText(db, ids, `¡Listo! Tu cita quedó confirmada para el ${when}.${meetLine}`)

    // After the confirmation so it never waits on this. Never throws.
    await moveDealsOnAppointment(
      db,
      { accountId, contactId, startIso: pending.startIso },
      access.timezone,
    )
  } catch (err) {
    console.error('[appointment-confirmation] handling failed:', err)
    // Every failure branch above already tells the customer something
    // went wrong — this outer catch is for anything unexpected (a
    // throwing contact lookup, a queryFreeBusy network error, etc.)
    // that would otherwise leave someone who just tapped "Confirmar"
    // with zero reply (review finding I4).
    try {
      await sendCustomerText(db, ids, GENERIC_FAILURE_TEXT)
    } catch {
      // Best-effort on top of best-effort — nothing left to do.
    }
  }
}

async function sendCustomerText(
  db: SupabaseClient,
  ids: { accountId: string; configOwnerUserId: string; conversationId: string; contactId: string },
  text: string,
): Promise<void> {
  try {
    await engineSendText({
      accountId: ids.accountId,
      userId: ids.configOwnerUserId,
      conversationId: ids.conversationId,
      contactId: ids.contactId,
      text,
      aiGenerated: true,
    })
  } catch (err) {
    console.error('[appointment-confirmation] failed to send customer text:', err)
  }
}
