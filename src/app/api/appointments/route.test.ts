import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requireRole: vi.fn(),
  state: {
    listRows: [] as Record<string, unknown>[],
    conflictRows: [] as { id: string }[],
    insertRows: [{ id: 'appt-new' }] as Record<string, unknown>[] | null,
    insertError: null as { message: string } | null,
    insertedPayloads: [] as Record<string, unknown>[],
    eqCalls: [] as { column: string; value: unknown }[],
  },
  getGoogleCalendarAccess: vi.fn(),
  createEvent: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: h.requireRole,
  UnauthorizedError: class UnauthorizedError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))
vi.mock('@/lib/google-calendar/get-access', () => ({ getGoogleCalendarAccess: h.getGoogleCalendarAccess }))
vi.mock('@/lib/google-calendar/google-api', () => ({ createEvent: h.createEvent }))
vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})

function appointmentsBuilder() {
  const payloadRef: { kind: string | null } = { kind: 'list' }
  const chain: Record<string, unknown> = {}
  chain.select = () => chain
  chain.eq = (column: string, value: unknown) => {
    h.state.eqCalls.push({ column, value })
    if (column === 'status') payloadRef.kind = 'conflict'
    return chain
  }
  chain.lt = () => chain
  chain.gt = () => chain
  chain.order = () => Promise.resolve({ data: h.state.listRows, error: null })
  chain.limit = () => Promise.resolve({ data: h.state.conflictRows, error: null })
  chain.insert = (payload: Record<string, unknown>) => {
    h.state.insertedPayloads.push(payload)
    return {
      select: () => Promise.resolve({ data: h.state.insertRows, error: h.state.insertError }),
    }
  }
  void payloadRef
  return chain
}

const supabase = {
  from: (table: string) => {
    if (table !== 'appointments') throw new Error(`unexpected table: ${table}`)
    return appointmentsBuilder()
  },
}

import { GET, POST } from './route'

function getRequest(from: string, to: string) {
  return new Request(`https://x.test/api/appointments?from=${from}&to=${to}`)
}
function postRequest(body: Record<string, unknown>) {
  return new Request('https://x.test/api/appointments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const FUTURE_START = '2027-06-20T15:00:00.000Z'

beforeEach(() => {
  h.requireRole.mockResolvedValue({ supabase, accountId: 'acct-1', userId: 'user-1' })
  h.state.listRows = [{ id: 'appt-1' }]
  h.state.conflictRows = []
  h.state.insertRows = [{ id: 'appt-new' }]
  h.state.insertError = null
  h.state.insertedPayloads = []
  h.state.eqCalls = []
  h.getGoogleCalendarAccess.mockResolvedValue({
    accessToken: 'tok',
    calendarId: 'primary',
    timezone: 'America/Lima',
  })
  h.createEvent.mockResolvedValue({ eventId: 'evt-1', meetLink: null })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/appointments', () => {
  it('requires only viewer role (read-only) and filters explicitly by account_id', async () => {
    const res = await GET(getRequest('2026-01-01T00:00:00.000Z', '2026-01-08T00:00:00.000Z'))
    expect(res.status).toBe(200)
    expect(h.requireRole).toHaveBeenCalledWith('viewer')
    expect(h.state.eqCalls).toContainEqual({ column: 'account_id', value: 'acct-1' })
  })
})

describe('POST /api/appointments', () => {
  const validBody = {
    client_name: 'Juana',
    client_email: 'juana@example.com',
    start_at: FUTURE_START,
    duration_minutes: 30,
  }

  it('creates the appointment on the happy path', async () => {
    const res = await POST(postRequest(validBody))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.id).toBe('appt-new')
    expect(h.state.insertedPayloads[0]).toMatchObject({ status: 'confirmed' })
  })

  it('rejects a start_at in the past (M5)', async () => {
    const res = await POST(postRequest({ ...validBody, start_at: '2020-01-01T00:00:00.000Z' }))
    expect(res.status).toBe(400)
    expect(h.createEvent).not.toHaveBeenCalled()
  })

  it('rejects a slot that overlaps an existing confirmed appointment (M1)', async () => {
    h.state.conflictRows = [{ id: 'other-appt' }]
    const res = await POST(postRequest(validBody))
    expect(res.status).toBe(409)
    expect(h.createEvent).not.toHaveBeenCalled()
  })

  it('still requires Google to be connected', async () => {
    h.getGoogleCalendarAccess.mockResolvedValue(null)
    const res = await POST(postRequest(validBody))
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.code).toBe('google_not_connected')
  })
})
