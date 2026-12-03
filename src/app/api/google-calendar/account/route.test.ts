import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ORIGINAL_ENV = { ...process.env }

let callerRole = 'admin'
let signedIn = true
const selectedColumns: string[] = []
const deleteEqCalls: [string, unknown][] = []
let accountRow: Record<string, unknown> | null = {
  google_email: 'owner@acme.test',
  active: true,
  timezone: 'America/Lima',
  work_days: [0, 1, 2, 3, 4],
  open_time: '09:00:00',
  close_time: '18:00:00',
  slot_duration_minutes: 30,
  // A real row also has this column — the point of this test is that
  // GET must never select/return it regardless.
  refresh_token: 'enc(super-secret-refresh-token)',
}

function makeSupabaseMock() {
  function builder(table: string) {
    let requestedColumns: string[] | null = null
    const result = () => {
      switch (table) {
        case 'profiles':
          return { data: { account_id: 'acct-1', account_role: callerRole }, error: null }
        case 'accounts':
          return { data: { id: 'acct-1', name: 'Acme' }, error: null }
        case 'google_calendar_accounts': {
          if (!accountRow) return { data: null, error: null }
          // Actually honor the requested column list — a test
          // asserting "refresh_token is never returned" must fail if
          // the real route's .select(...) string is ever widened.
          if (!requestedColumns) return { data: accountRow, error: null }
          const projected: Record<string, unknown> = {}
          for (const col of requestedColumns) projected[col] = accountRow[col]
          return { data: projected, error: null }
        }
        default:
          return { data: null, error: null }
      }
    }
    const b: Record<string, unknown> = {}
    b.select = vi.fn((cols: string) => {
      if (table === 'google_calendar_accounts') {
        selectedColumns.push(cols)
        requestedColumns = cols.split(',').map((c) => c.trim())
      }
      return b
    })
    b.eq = vi.fn((col: string, val: unknown) => {
      if (table === 'google_calendar_accounts') deleteEqCalls.push([col, val])
      return b
    })
    b.neq = vi.fn(() => b)
    b.maybeSingle = vi.fn(async () => result())
    b.delete = vi.fn(() => b)
    b.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null })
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
    from: vi.fn((table: string) => builder(table)),
  }
}

let supabaseMock = makeSupabaseMock()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => supabaseMock),
}))

import { GET, DELETE } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  signedIn = true
  supabaseMock = makeSupabaseMock()
  selectedColumns.length = 0
  deleteEqCalls.length = 0
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe('GET /api/google-calendar/account', () => {
  it('never selects or returns the refresh_token column', async () => {
    const res = await GET()
    const body = await res.json()
    expect(selectedColumns[0]).not.toContain('refresh_token')
    expect(JSON.stringify(body)).not.toContain('super-secret-refresh-token')
    expect(body.account.google_email).toBe('owner@acme.test')
  })

  it('returns null when there is no connected account', async () => {
    accountRow = null
    const res = await GET()
    const body = await res.json()
    expect(body.account).toBeNull()
  })

  it('returns 403 for a non-admin', async () => {
    callerRole = 'agent'
    const res = await GET()
    expect(res.status).toBe(403)
  })
})

describe('DELETE /api/google-calendar/account', () => {
  it('scopes the delete to the caller\'s own account id', async () => {
    const res = await DELETE()
    expect(res.status).toBe(200)
    expect(deleteEqCalls).toContainEqual(['account_id', 'acct-1'])
  })

  it('returns 403 for a non-admin', async () => {
    callerRole = 'agent'
    const res = await DELETE()
    expect(res.status).toBe(403)
  })
})
