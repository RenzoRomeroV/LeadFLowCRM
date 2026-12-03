import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  state: {
    user: { id: 'user-1' } as { id: string } | null,
    profile: { account_id: 'acct-1' } as Record<string, unknown> | null,
    account: { mfa_required: true } as Record<string, unknown> | null,
  },
  cookieValue: undefined as string | undefined,
}))

function fakeSupabase() {
  return {
    auth: { getUser: () => Promise.resolve({ data: { user: h.state.user }, error: null }) },
    from(table: string) {
      if (table === 'profiles') {
        return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: h.state.profile, error: null }) }) }) }
      }
      if (table === 'accounts') {
        return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: h.state.account, error: null }) }) }) }
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

vi.mock('@/lib/supabase/server', () => ({ createClient: () => Promise.resolve(fakeSupabase()) }))
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (h.cookieValue ? { name, value: h.cookieValue } : undefined),
    }),
}))

import { GET } from './route'
import { buildMfaCookieToken } from '@/lib/auth/mfa-cookie'

beforeEach(() => {
  h.state.user = { id: 'user-1' }
  h.state.profile = { account_id: 'acct-1' }
  h.state.account = { mfa_required: true }
  h.cookieValue = undefined
})

describe('GET /api/mfa/status', () => {
  it('returns 401 with no session', async () => {
    h.state.user = null
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('reports required=true, verified=false with no cookie', async () => {
    const res = await GET()
    const body = await res.json()
    expect(body).toEqual({ required: true, verified: false })
  })

  it('reports verified=true with a valid cookie for this user', async () => {
    h.cookieValue = buildMfaCookieToken('user-1', Math.floor(Date.now() / 1000), process.env.ENCRYPTION_KEY!)
    const res = await GET()
    const body = await res.json()
    expect(body).toEqual({ required: true, verified: true })
  })

  it('reports required=false when the account does not need mfa', async () => {
    h.state.account = { mfa_required: false }
    const res = await GET()
    const body = await res.json()
    expect(body).toEqual({ required: false, verified: false })
  })
})
