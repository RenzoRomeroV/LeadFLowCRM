import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ORIGINAL_ENV = { ...process.env }

let callerRole = 'admin'
let signedIn = true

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
    for (const m of ['select', 'eq', 'neq']) b[m] = vi.fn(() => b)
    b.maybeSingle = vi.fn(async () => result())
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
import { __resetRateLimitForTests } from '@/lib/rate-limit'

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  signedIn = true
  supabaseMock = makeSupabaseMock()
  process.env.META_APP_ID = 'app-id'
  process.env.NEXT_PUBLIC_SITE_URL = 'https://x.test'
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe('GET /api/social/connect', () => {
  it('redirects to the Facebook OAuth dialog with a state cookie, for an admin', async () => {
    callerRole = 'admin'
    const res = await GET(new Request('https://x.test/api/social/connect'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toContain('client_id=')
    expect(res.headers.get('set-cookie')).toContain('social_oauth_state=')
  })

  it('remembers in a cookie that the flow runs in a popup (?popup=1)', async () => {
    const res = await GET(new Request('https://x.test/api/social/connect?popup=1'))
    expect(res.headers.get('set-cookie')).toContain('social_oauth_popup=1')
  })

  it('clears the popup cookie for a full-page connect', async () => {
    const res = await GET(new Request('https://x.test/api/social/connect'))
    expect(res.headers.get('set-cookie')).toMatch(/social_oauth_popup=;/)
  })

  it('returns 403 for a non-admin', async () => {
    callerRole = 'agent'
    const res = await GET(new Request('https://x.test/api/social/connect'))
    expect(res.status).toBe(403)
  })

  it('returns 429 past the rate limit', async () => {
    callerRole = 'admin'
    for (let i = 0; i < 30; i++) await GET(new Request('https://x.test/api/social/connect'))
    const res = await GET(new Request('https://x.test/api/social/connect'))
    expect(res.status).toBe(429)
  })

  it('redirects to Settings with a not_configured error when META_APP_ID is missing', async () => {
    delete process.env.META_APP_ID
    const res = await GET(new Request('https://x.test/api/social/connect'))
    expect(res.headers.get('location')).toContain('error=not_configured')
  })
})
