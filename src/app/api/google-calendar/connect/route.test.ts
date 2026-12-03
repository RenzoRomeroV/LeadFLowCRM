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
import { GOOGLE_STATE_COOKIE_NAME } from '@/lib/social/oauth-state'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  signedIn = true
  supabaseMock = makeSupabaseMock()
  process.env.GOOGLE_CLIENT_ID = 'client-id'
  process.env.NEXT_PUBLIC_SITE_URL = 'https://x.test'
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe('GET /api/google-calendar/connect', () => {
  it('redirects to the Google OAuth dialog with a state cookie, for an admin', async () => {
    const res = await GET(new Request('https://x.test/api/google-calendar/connect'))
    expect(res.status).toBe(302)
    const location = res.headers.get('location')!
    expect(location).toContain('client_id=client-id')
    const setCookie = res.headers.get('set-cookie')!
    expect(setCookie).toContain(`${GOOGLE_STATE_COOKIE_NAME}=`)
    // The state value in the redirect URL must match the one just set
    // in the cookie — otherwise the callback's CSRF check would always
    // fail.
    const stateInUrl = new URL(location).searchParams.get('state')
    const stateInCookie = setCookie.split(`${GOOGLE_STATE_COOKIE_NAME}=`)[1]!.split(';')[0]
    expect(stateInUrl).toBe(stateInCookie)
  })

  it('returns 403 for a non-admin', async () => {
    callerRole = 'agent'
    const res = await GET(new Request('https://x.test/api/google-calendar/connect'))
    expect(res.status).toBe(403)
  })

  it('returns 429 past the rate limit', async () => {
    for (let i = 0; i < 30; i++) await GET(new Request('https://x.test/api/google-calendar/connect'))
    const res = await GET(new Request('https://x.test/api/google-calendar/connect'))
    expect(res.status).toBe(429)
  })

  it('redirects to Settings with a not_configured error when GOOGLE_CLIENT_ID is missing', async () => {
    delete process.env.GOOGLE_CLIENT_ID
    const res = await GET(new Request('https://x.test/api/google-calendar/connect'))
    expect(res.headers.get('location')).toContain('error=not_configured')
  })
})
