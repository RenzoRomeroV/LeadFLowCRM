import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  row: null as Record<string, unknown> | null,
  supabase: null as unknown,
  getGoogleCalendarAccess: vi.fn(),
  sendEmail: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({ supabase: h.supabase, accountId: 'acct-1', userId: 'user-1' })),
  UnauthorizedError: class UnauthorizedError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))
vi.mock('@/lib/google-calendar/get-access', () => ({ getGoogleCalendarAccess: h.getGoogleCalendarAccess }))
vi.mock('@/lib/email/resend', () => ({ sendEmail: h.sendEmail }))
vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})

h.supabase = {
  from: () => ({
    select: () => ({
      eq: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: h.row, error: null }),
        }),
      }),
    }),
  }),
}

import { PATCH } from './route'

function patchRequest() {
  return new Request('https://x.test/api/appointments/appt-1/remind', { method: 'PATCH' })
}
const ctx = { params: Promise.resolve({ id: 'appt-1' }) }

beforeEach(() => {
  h.row = {
    client_name: 'Juana',
    client_email: 'juana@example.com',
    start_at: '2026-06-20T15:00:00.000Z',
    status: 'confirmed',
    meet_link: null,
  }
  h.getGoogleCalendarAccess.mockResolvedValue({ timezone: 'America/Lima' })
  h.sendEmail.mockResolvedValue(undefined)
})

describe('PATCH /api/appointments/[id]/remind', () => {
  it('sends the reminder on the happy path', async () => {
    const res = await PATCH(patchRequest(), ctx)
    expect(res.status).toBe(200)
    expect(h.sendEmail).toHaveBeenCalledTimes(1)
  })

  it('still sends the reminder (falling back to the default timezone) when Google access throws — I4/M1', async () => {
    h.getGoogleCalendarAccess.mockRejectedValue(new Error('refresh token revoked'))
    const res = await PATCH(patchRequest(), ctx)
    expect(res.status).toBe(200)
    expect(h.sendEmail).toHaveBeenCalledTimes(1)
  })

  it('returns 400 for an appointment that is no longer confirmed', async () => {
    h.row = { ...h.row!, status: 'cancelled' }
    const res = await PATCH(patchRequest(), ctx)
    expect(res.status).toBe(400)
  })
})
