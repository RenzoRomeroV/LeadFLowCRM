import { beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'
let signedIn = true
let storedAccounts: Record<string, unknown>[] = []
let socialAccountDeletes = 0

function pick<T extends Record<string, unknown>>(row: T, fields: string[]) {
  const out: Record<string, unknown> = {}
  for (const f of fields) out[f] = row[f]
  return out
}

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
    let selectedFields: string[] = []
    const b: Record<string, unknown> = {}
    b.select = vi.fn((fields: string) => {
      selectedFields = fields.split(',').map((f) => f.trim())
      return b
    })
    b.eq = vi.fn(() => b)
    b.neq = vi.fn(() => b)
    b.maybeSingle = vi.fn(async () => result())
    b.delete = vi.fn(() => {
      if (table === 'social_accounts') socialAccountDeletes += 1
      return b
    })
    b.then = (resolve: (v: unknown) => unknown) => {
      if (table === 'social_accounts' && selectedFields.length > 0) {
        return resolve({ data: storedAccounts.map((r) => pick(r, selectedFields)), error: null })
      }
      return resolve({ data: null, error: null })
    }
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

import { DELETE, GET } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

function deleteRequest(id: string) {
  return new Request('https://x.test/api/social/accounts', {
    method: 'DELETE',
    body: JSON.stringify({ id }),
  })
}

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  signedIn = true
  storedAccounts = []
  socialAccountDeletes = 0
  supabaseMock = makeSupabaseMock()
})

describe('GET /api/social/accounts', () => {
  it('lists connected accounts without the access_token field', async () => {
    storedAccounts = [{ id: 'sa1', platform: 'facebook', name: 'Acme Page', access_token: 'enc' }]
    const res = await GET(new Request('https://x.test/api/social/accounts'))
    const body = await res.json()
    expect(body.accounts).toEqual([{ id: 'sa1', platform: 'facebook', name: 'Acme Page' }])
  })

  it('returns 403 for a non-admin', async () => {
    callerRole = 'agent'
    const res = await GET(new Request('https://x.test/api/social/accounts'))
    expect(res.status).toBe(403)
  })

  it('returns 429 past the rate limit', async () => {
    for (let i = 0; i < 30; i++) await GET(new Request('https://x.test/api/social/accounts'))
    const res = await GET(new Request('https://x.test/api/social/accounts'))
    expect(res.status).toBe(429)
  })
})

describe('DELETE /api/social/accounts', () => {
  it('deletes a connected account', async () => {
    const res = await DELETE(deleteRequest('sa1'))
    expect(res.status).toBe(200)
    expect(socialAccountDeletes).toBe(1)
  })

  it('returns 403 for a non-admin', async () => {
    callerRole = 'agent'
    const res = await DELETE(deleteRequest('sa1'))
    expect(res.status).toBe(403)
  })

  it('returns 429 past the rate limit', async () => {
    for (let i = 0; i < 30; i++) await DELETE(deleteRequest('sa1'))
    const res = await DELETE(deleteRequest('sa1'))
    expect(res.status).toBe(429)
  })
})
