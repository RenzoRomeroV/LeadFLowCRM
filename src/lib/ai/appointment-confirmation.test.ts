import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  getGoogleCalendarAccess: vi.fn(),
  createEvent: vi.fn(),
  deleteEvent: vi.fn(),
  queryFreeBusy: vi.fn(),
  isSlotAvailable: vi.fn(),
  moveDealsOnAppointment: vi.fn(),
  engineSendText: vi.fn(),
  state: {
    pending: null as Record<string, unknown> | null,
    claimRows: [{ id: 'conv-1' }] as { id: string }[] | null,
    insertErr: null as { message: string } | null,
    inserted: [] as Record<string, unknown>[],
  },
}))

vi.mock('@/lib/google-calendar/get-access', () => ({
  getGoogleCalendarAccess: h.getGoogleCalendarAccess,
}))
vi.mock('@/lib/google-calendar/google-api', () => ({
  createEvent: h.createEvent,
  deleteEvent: h.deleteEvent,
  queryFreeBusy: h.queryFreeBusy,
}))
vi.mock('./availability', () => ({
  isSlotAvailable: h.isSlotAvailable,
}))
vi.mock('@/lib/pipelines/auto-deal', () => ({
  moveDealsOnAppointment: h.moveDealsOnAppointment,
}))
vi.mock('@/lib/flows/meta-send', () => ({
  engineSendText: h.engineSendText,
}))

function fakeDb() {
  return {
    from: (table: string) => {
      if (table === 'conversations') {
        return {
          // .select('pending_appointment').eq('id', X).maybeSingle() — read.
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: { pending_appointment: h.state.pending }, error: null }),
            }),
          }),
          // .update({...}).eq('id', X).eq('pending_appointment->>id', nonce).select('id') — atomic claim.
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => Promise.resolve({ data: h.state.claimRows, error: null }),
              }),
            }),
          }),
        }
      }
      if (table === 'contacts') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: () => Promise.resolve({ data: { phone: '+51999999999' }, error: null }) }),
          }),
        }
      }
      if (table === 'appointments') {
        return {
          insert: (row: Record<string, unknown>) => {
            h.state.inserted.push(row)
            return Promise.resolve({ error: h.state.insertErr })
          },
        }
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

import {
  handleAppointmentConfirmationReply,
  APPOINTMENT_CONFIRM_PREFIX,
  APPOINTMENT_CHANGE_PREFIX,
} from './appointment-confirmation'

const BASE_PENDING = {
  id: 'nonce-1',
  clientName: 'Juana',
  clientEmail: 'juana@example.com',
  reason: 'Consulta',
  startIso: '2026-06-20T15:00:00.000Z',
  endIso: '2026-06-20T15:30:00.000Z',
  createdAt: '2026-06-01T00:00:00.000Z',
}

const ARGS = {
  accountId: 'acct-1',
  conversationId: 'conv-1',
  contactId: 'contact-1',
  configOwnerUserId: 'user-1',
}

beforeEach(() => {
  h.state.pending = { ...BASE_PENDING }
  h.state.claimRows = [{ id: 'conv-1' }]
  h.state.insertErr = null
  h.state.inserted = []
  h.getGoogleCalendarAccess.mockResolvedValue({
    accessToken: 'tok',
    calendarId: 'primary',
    timezone: 'America/Lima',
    workDays: [0, 1, 2, 3, 4],
    openTime: '09:00',
    closeTime: '18:00',
    slotDurationMinutes: 30,
  })
  h.queryFreeBusy.mockResolvedValue([])
  h.isSlotAvailable.mockReturnValue(true)
  h.createEvent.mockResolvedValue({ eventId: 'evt-1', meetLink: 'https://meet.google.com/abc' })
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'm1' })
  h.moveDealsOnAppointment.mockReset()
  h.moveDealsOnAppointment.mockResolvedValue(undefined)
})

describe('handleAppointmentConfirmationReply — nonce matching (I1/I8)', () => {
  it('ignores a button tap whose nonce does not match the pending draft', async () => {
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}some-other-nonce`,
    })
    expect(h.createEvent).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('ignores a stale tap once the draft has already been claimed (double-tap / redelivery)', async () => {
    h.state.claimRows = [] // the atomic claim affected 0 rows — already handled
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}nonce-1`,
    })
    expect(h.createEvent).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('ignores a tap when there is no pending draft at all', async () => {
    h.state.pending = null
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}nonce-1`,
    })
    expect(h.createEvent).not.toHaveBeenCalled()
  })

  it('creates the event and confirms when the nonce matches and the claim succeeds', async () => {
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}nonce-1`,
    })
    expect(h.createEvent).toHaveBeenCalledTimes(1)
    expect(h.state.inserted).toHaveLength(1)
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('confirmada') }),
    )
  })

  it('handles appointment_change by clearing the draft and asking what to change, without booking', async () => {
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CHANGE_PREFIX}nonce-1`,
    })
    expect(h.createEvent).not.toHaveBeenCalled()
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('cambiar') }),
    )
  })
})

describe('handleAppointmentConfirmationReply — pipeline deals', () => {
  it('moves deals on a confirmed booking', async () => {
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}nonce-1`,
    })
    expect(h.moveDealsOnAppointment).toHaveBeenCalledWith(
      expect.anything(),
      {
        accountId: 'acct-1',
        contactId: 'contact-1',
        startIso: BASE_PENDING.startIso,
      },
      'America/Lima',
    )
  })

  it('does not move deals when the insert fails', async () => {
    h.state.insertErr = { message: 'db down' }
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}nonce-1`,
    })
    expect(h.moveDealsOnAppointment).not.toHaveBeenCalled()
  })
})

describe('handleAppointmentConfirmationReply — failure messaging (I4) and rollback (I5)', () => {
  it('tells the customer when Google access fails to load, instead of leaving them with no reply', async () => {
    h.getGoogleCalendarAccess.mockRejectedValue(new Error('refresh token revoked'))
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}nonce-1`,
    })
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('rolls back the Google event and warns the customer when the appointment insert fails', async () => {
    h.state.insertErr = { message: 'db down' }
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}nonce-1`,
    })
    expect(h.deleteEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'evt-1' }))
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('problema') }),
    )
    // Never claims success when the business's own record of the
    // booking failed to save.
    expect(h.engineSendText).not.toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('confirmada') }),
    )
  })

  it('messages the customer even when an unexpected error escapes every inner try/catch', async () => {
    h.queryFreeBusy.mockRejectedValue(new Error('network blip'))
    await handleAppointmentConfirmationReply(fakeDb() as never, {
      ...ARGS,
      buttonId: `${APPOINTMENT_CONFIRM_PREFIX}nonce-1`,
    })
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })
})
