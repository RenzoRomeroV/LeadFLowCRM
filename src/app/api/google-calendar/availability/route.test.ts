import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ORIGINAL_ENV = { ...process.env }

let callerRole = 'admin'
let signedIn = true
let updateShouldReturnEmpty = false
let updateShouldError = false
const updatedRows: Record<string, unknown>[] = []

function makeSupabaseMock() {
  function builder(table: string) {
    const result = () => {
      switch (table) {
        case 'profiles':
          return { data: { account_id: 'acct-1', account_role: callerRole }, error: null }
        case 'accounts':
          return { data: { id: 'acct-1', name: 'Acme' }, error: null }
        default:
          return { data: null, error: null }
      }
    }
    const b: Record<string, unknown> = {}
    b.select = vi.fn(() => b)
    b.eq = vi.fn(() => b)
    b.neq = vi.fn(() => b)
    b.maybeSingle = vi.fn(async () => result())
    b.update = vi.fn((row: Record<string, unknown>) => {
      if (table === 'google_calendar_accounts') updatedRows.push(row)
      return b
    })
    // .update(...).eq(...).select(...) resolves here
    b.then = undefined
    return b
  }
  const base = () => {
    const b = builder('google_calendar_accounts')
    // select() is the end of the .update(...).eq(...).select(...) chain
    // for this table — resolve the final result here instead of
    // returning `b` for further chaining.
    b.select = vi.fn(() => {
      if (updateShouldError) return Promise.resolve({ data: null, error: { message: 'db exploded' } })
      if (updateShouldReturnEmpty) return Promise.resolve({ data: [], error: null })
      return Promise.resolve({ data: [{ account_id: 'acct-1' }], error: null })
    })
    return b
  }
  return {
    auth: {
      getUser: vi.fn(async () =>
        signedIn
          ? { data: { user: { id: 'user-1' } }, error: null }
          : { data: { user: null }, error: { message: 'no session' } },
      ),
    },
    from: vi.fn((table: string) => (table === 'google_calendar_accounts' ? base() : builder(table))),
  }
}

let supabaseMock = makeSupabaseMock()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => supabaseMock),
}))

import { PUT } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

function putRequest(body: Record<string, unknown>) {
  return new Request('https://x.test/api/google-calendar/availability', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const validBody = {
  timezone: 'America/Lima',
  work_days: [0, 1, 2, 3, 4],
  open_time: '09:00',
  close_time: '18:00',
  slot_duration_minutes: 30,
}

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  signedIn = true
  updateShouldReturnEmpty = false
  updateShouldError = false
  updatedRows.length = 0
  supabaseMock = makeSupabaseMock()
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe('PUT /api/google-calendar/availability', () => {
  it('saves a well-formed schedule', async () => {
    const res = await PUT(putRequest(validBody))
    expect(res.status).toBe(200)
    expect(updatedRows[0]).toMatchObject({ timezone: 'America/Lima', slot_duration_minutes: 30 })
  })

  it('rejects an invalid schedule with 400 and never reaches the database', async () => {
    const res = await PUT(putRequest({ ...validBody, close_time: '08:00' }))
    expect(res.status).toBe(400)
    expect(updatedRows).toHaveLength(0)
  })

  it('rejects a non-integer slot duration with 400 instead of a raw DB error', async () => {
    const res = await PUT(putRequest({ ...validBody, slot_duration_minutes: 30.5 }))
    expect(res.status).toBe(400)
    expect(updatedRows).toHaveLength(0)
  })

  it('returns 400 "not connected" when there is no Google account yet, without leaking a DB message', async () => {
    updateShouldReturnEmpty = true
    const res = await PUT(putRequest(validBody))
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.error).not.toContain('db exploded')
  })

  it('returns a generic 500 on a real database error, never the raw message', async () => {
    updateShouldError = true
    const res = await PUT(putRequest(validBody))
    const body = await res.json()
    expect(res.status).toBe(500)
    expect(body.error).not.toContain('db exploded')
  })

  it('returns 403 for a non-admin', async () => {
    callerRole = 'agent'
    const res = await PUT(putRequest(validBody))
    expect(res.status).toBe(403)
  })
})
