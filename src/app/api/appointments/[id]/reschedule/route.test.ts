import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  supabase: null as unknown,
  state: {
    conflictRows: [] as { id: string }[],
    claimRows: [
      {
        id: 'appt-1',
        client_name: 'Juana',
        client_email: 'juana@example.com',
        client_phone: '+51999999999',
        reason: 'Consulta',
        contact_id: 'contact-1',
        google_event_id: 'old-event',
        start_at: '2026-06-10T15:00:00.000Z',
      },
    ] as Record<string, unknown>[],
    insertRows: [{ id: 'appt-2' }] as Record<string, unknown>[] | null,
    insertError: null as { message: string } | null,
    linkError: null as { message: string } | null,
    revertError: null as { message: string } | null,
    revertCalls: [] as Record<string, unknown>[],
    linkCalls: [] as Record<string, unknown>[],
    insertedRows: [] as Record<string, unknown>[],
  },
  getGoogleCalendarAccess: vi.fn(),
  createEvent: vi.fn(),
  deleteEvent: vi.fn(),
  sendEmail: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({ supabase: h.supabase, accountId: 'acct-1', userId: 'user-1' })),
  UnauthorizedError: class UnauthorizedError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))

vi.mock('@/lib/google-calendar/get-access', () => ({
  getGoogleCalendarAccess: h.getGoogleCalendarAccess,
}))
vi.mock('@/lib/google-calendar/google-api', () => ({
  createEvent: h.createEvent,
  deleteEvent: h.deleteEvent,
}))
vi.mock('@/lib/email/resend', () => ({ sendEmail: h.sendEmail }))

function appointmentsBuilder() {
  const payloadRef: { kind: string | null } = { kind: null }
  const chain: Record<string, unknown> = {}
  chain.select = () => {
    if (payloadRef.kind === null) payloadRef.kind = 'conflict'
    else if (payloadRef.kind === 'claim-update') payloadRef.kind = 'claim'
    else if (payloadRef.kind === 'insert-pending') payloadRef.kind = 'insert'
    return chain
  }
  chain.eq = () => chain
  chain.neq = () => chain
  chain.lt = () => chain
  chain.gt = () => chain
  chain.limit = () => chain
  chain.update = (payload: Record<string, unknown>) => {
    if (payload.status === 'rescheduled') payloadRef.kind = 'claim-update'
    else if (payload.status === 'confirmed') {
      payloadRef.kind = 'revert'
      h.state.revertCalls.push(payload)
    } else if ('rescheduled_to_id' in payload) {
      payloadRef.kind = 'link'
      h.state.linkCalls.push(payload)
    }
    return chain
  }
  chain.insert = (payload: Record<string, unknown>) => {
    payloadRef.kind = 'insert-pending'
    h.state.insertedRows.push(payload)
    return chain
  }
  chain.then = (resolve: (v: { data: unknown; error: unknown }) => void) => {
    switch (payloadRef.kind) {
      case 'conflict':
        return resolve({ data: h.state.conflictRows, error: null })
      case 'claim':
        return resolve({ data: h.state.claimRows, error: null })
      case 'insert':
        return resolve({ data: h.state.insertRows, error: h.state.insertError })
      case 'link':
        return resolve({ data: null, error: h.state.linkError })
      case 'revert':
        return resolve({ data: null, error: h.state.revertError })
      default:
        return resolve({ data: null, error: null })
    }
  }
  return chain
}

h.supabase = {
  from: (table: string) => {
    if (table !== 'appointments') throw new Error(`unexpected table: ${table}`)
    return appointmentsBuilder()
  },
}

vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})

import { PATCH } from './route'

function patchRequest(body: Record<string, unknown>) {
  return new Request('https://x.test/api/appointments/appt-1/reschedule', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
const ctx = { params: Promise.resolve({ id: 'appt-1' }) }

const VALID_BODY = {
  start_at: '2026-06-20T15:00:00.000Z',
  duration_minutes: 30,
  reason: 'El cliente pidió otro horario',
}

const GOOGLE_ACCESS = {
  accessToken: 'tok',
  calendarId: 'primary',
  timezone: 'America/Lima',
  workDays: [0, 1, 2, 3, 4],
  openTime: '09:00',
  closeTime: '18:00',
  slotDurationMinutes: 30,
}

beforeEach(() => {
  h.state.conflictRows = []
  h.state.claimRows = [
    {
      id: 'appt-1',
      client_name: 'Juana',
      client_email: 'juana@example.com',
      client_phone: '+51999999999',
      reason: 'Consulta',
      contact_id: 'contact-1',
      google_event_id: 'old-event',
      start_at: '2026-06-10T15:00:00.000Z',
    },
  ]
  h.state.insertRows = [{ id: 'appt-2' }]
  h.state.insertError = null
  h.state.linkError = null
  h.state.revertError = null
  h.state.revertCalls = []
  h.state.linkCalls = []
  h.state.insertedRows = []
  h.getGoogleCalendarAccess.mockResolvedValue(GOOGLE_ACCESS)
  h.createEvent.mockResolvedValue({ eventId: 'new-event', meetLink: 'https://meet.google.com/xyz' })
  h.deleteEvent.mockResolvedValue(undefined)
  h.sendEmail.mockResolvedValue(undefined)
})

describe('PATCH /api/appointments/[id]/reschedule', () => {
  it('rejects a conflicting slot with 409 before claiming anything', async () => {
    h.state.conflictRows = [{ id: 'other-appt' }]
    const res = await PATCH(patchRequest(VALID_BODY), ctx)
    expect(res.status).toBe(409)
    expect(h.createEvent).not.toHaveBeenCalled()
  })

  it('creates the new Google event BEFORE deleting the old one (I1)', async () => {
    await PATCH(patchRequest(VALID_BODY), ctx)
    const createOrder = h.createEvent.mock.invocationCallOrder[0]
    const deleteOrder = h.deleteEvent.mock.invocationCallOrder[0]
    expect(createOrder).toBeLessThan(deleteOrder)
  })

  it('returns 400 when the atomic claim affects no rows (already rescheduled/cancelled elsewhere — I3)', async () => {
    h.state.claimRows = []
    const res = await PATCH(patchRequest(VALID_BODY), ctx)
    expect(res.status).toBe(400)
    expect(h.createEvent).not.toHaveBeenCalled()
  })

  it('reverts the claim and never deletes the old event when Google is not connected', async () => {
    h.getGoogleCalendarAccess.mockResolvedValue(null)
    const res = await PATCH(patchRequest(VALID_BODY), ctx)
    expect(res.status).toBe(400)
    expect(h.state.revertCalls).toHaveLength(1)
    expect(h.deleteEvent).not.toHaveBeenCalled()
  })

  it('reverts the claim when creating the new Google event fails, and never touches the old event', async () => {
    h.createEvent.mockRejectedValue(new Error('Google down'))
    const res = await PATCH(patchRequest(VALID_BODY), ctx)
    expect(res.status).toBe(502)
    expect(h.state.revertCalls).toHaveLength(1)
    expect(h.deleteEvent).not.toHaveBeenCalled()
  })

  it('rolls back the orphaned new event and reverts the claim when the insert fails (I2a)', async () => {
    h.state.insertRows = null
    h.state.insertError = { message: 'db down' }
    const res = await PATCH(patchRequest(VALID_BODY), ctx)
    expect(res.status).toBe(500)
    expect(h.deleteEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'new-event' }))
    expect(h.state.revertCalls).toHaveLength(1)
  })

  it('still succeeds (logging only) when the backlink update fails after the new row is live', async () => {
    h.state.linkError = { message: 'db hiccup' }
    const res = await PATCH(patchRequest(VALID_BODY), ctx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.id).toBe('appt-2')
  })

  it('on full success: deletes the old event, inserts the new row, and emails the client', async () => {
    const res = await PATCH(patchRequest(VALID_BODY), ctx)
    expect(res.status).toBe(200)
    expect(h.deleteEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'old-event' }))
    expect(h.state.insertedRows[0]).toMatchObject({ status: 'confirmed', client_name: 'Juana' })
    expect(h.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'juana@example.com' }))
  })
})
