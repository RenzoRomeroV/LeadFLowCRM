import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  supabase: null as unknown,
  state: {
    claimRows: [
      {
        id: 'appt-1',
        client_name: 'Juana',
        client_email: 'juana@example.com',
        reason: 'Consulta',
        start_at: '2026-06-10T15:00:00.000Z',
        google_event_id: 'event-1',
      },
    ] as Record<string, unknown>[] | null,
    claimErr: null as { message: string } | null,
  },
  getGoogleCalendarAccess: vi.fn(),
  deleteEvent: vi.fn(),
  sendEmail: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({ supabase: h.supabase, accountId: 'acct-1', userId: 'user-1' })),
  UnauthorizedError: class UnauthorizedError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))
vi.mock('@/lib/google-calendar/get-access', () => ({ getGoogleCalendarAccess: h.getGoogleCalendarAccess }))
vi.mock('@/lib/google-calendar/google-api', () => ({ deleteEvent: h.deleteEvent }))
vi.mock('@/lib/email/resend', () => ({ sendEmail: h.sendEmail }))
vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})

h.supabase = {
  from: (table: string) => {
    if (table !== 'appointments') throw new Error(`unexpected table: ${table}`)
    const chain: Record<string, unknown> = {
      update: () => chain,
      eq: () => chain,
      select: () => Promise.resolve({ data: h.state.claimRows, error: h.state.claimErr }),
    }
    return chain
  },
}

import { PATCH } from './route'

function patchRequest(body: Record<string, unknown>) {
  return new Request('https://x.test/api/appointments/appt-1/cancel', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}
const ctx = { params: Promise.resolve({ id: 'appt-1' }) }
const GOOGLE_ACCESS = { accessToken: 'tok', calendarId: 'primary', timezone: 'America/Lima' }

beforeEach(() => {
  h.state.claimRows = [
    {
      id: 'appt-1',
      client_name: 'Juana',
      client_email: 'juana@example.com',
      reason: 'Consulta',
      start_at: '2026-06-10T15:00:00.000Z',
      google_event_id: 'event-1',
    },
  ]
  h.state.claimErr = null
  h.getGoogleCalendarAccess.mockResolvedValue(GOOGLE_ACCESS)
  h.deleteEvent.mockResolvedValue(undefined)
  h.sendEmail.mockResolvedValue(undefined)
})

describe('PATCH /api/appointments/[id]/cancel', () => {
  it('returns 400 when the atomic claim affects no rows (already cancelled/rescheduled elsewhere)', async () => {
    h.state.claimRows = []
    const res = await PATCH(patchRequest({ reason: 'x' }), ctx)
    expect(res.status).toBe(400)
  })

  it('cancels successfully and reports the Google event as removed', async () => {
    const res = await PATCH(patchRequest({ reason: 'x' }), ctx)
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ success: true, google_event_removed: true })
    expect(h.deleteEvent).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'event-1' }))
  })

  it('does not hard-fail when loading Google access throws (revoked token) — I4/M1', async () => {
    h.getGoogleCalendarAccess.mockRejectedValue(new Error('refresh token revoked'))
    const res = await PATCH(patchRequest({ reason: 'x' }), ctx)
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.google_event_removed).toBe(false)
    expect(h.sendEmail).toHaveBeenCalledTimes(1)
  })

  it('flags google_event_removed:false when there is no active Google connection', async () => {
    h.getGoogleCalendarAccess.mockResolvedValue(null)
    const res = await PATCH(patchRequest({ reason: 'x' }), ctx)
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.google_event_removed).toBe(false)
    expect(h.deleteEvent).not.toHaveBeenCalled()
  })

  it('flags google_event_removed:false when the delete call itself fails, without failing the request', async () => {
    h.deleteEvent.mockRejectedValue(new Error('Google error: 500'))
    const res = await PATCH(patchRequest({ reason: 'x' }), ctx)
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.google_event_removed).toBe(false)
  })
})
