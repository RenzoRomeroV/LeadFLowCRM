import { beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'
let signedIn = true

function makeSupabaseMock() {
  function builder(table: string) {
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'limit']) b[m] = vi.fn(() => b)
    const single = async () =>
      table === 'profiles'
        ? { data: { account_id: 'acct-1', account_role: callerRole }, error: null }
        : table === 'accounts'
          ? { data: { id: 'acct-1', name: 'Acme' }, error: null }
          : { data: null, error: null }
    b.single = vi.fn(single)
    b.maybeSingle = vi.fn(single)
    b.then = (resolve: (v: unknown) => unknown) => resolve({ count: 0, data: null, error: null })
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

import { GET } from './route'

beforeEach(() => {
  callerRole = 'admin'
  signedIn = true
  supabaseMock = makeSupabaseMock()
})

describe('GET /api/onboarding/status', () => {
  it('returns the checklist for an admin on an empty account', async () => {
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.checklist.pendingCount).toBe(7)
  })

  it('refuses an agent with 403', async () => {
    callerRole = 'agent'
    expect((await GET()).status).toBe(403)
  })

  it('answers 401 without a session', async () => {
    signedIn = false
    expect((await GET()).status).toBe(401)
  })
})
