import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'
let signedIn = true
const googleAccountUpserts: Record<string, unknown>[] = []
let upsertShouldFail = false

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
    b.upsert = vi.fn(async (row: Record<string, unknown>) => {
      if (table === 'google_calendar_accounts') {
        googleAccountUpserts.push(row)
        if (upsertShouldFail) return { data: null, error: { message: 'upsert failed' } }
      }
      return { data: null, error: null }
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
    from: vi.fn((table: string) => builder(table)),
  }
}

let supabaseMock = makeSupabaseMock()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => supabaseMock),
}))

vi.mock('@/lib/whatsapp/encryption', () => ({
  encrypt: vi.fn((plain: string) => `enc(${plain})`),
}))

const mockExchangeCode = vi.fn()
const mockGetUserEmail = vi.fn()
vi.mock('@/lib/google-calendar/google-api', () => ({
  exchangeCode: (...args: unknown[]) => mockExchangeCode(...args),
  getUserEmail: (...args: unknown[]) => mockGetUserEmail(...args),
}))

import { GET } from './route'
import { GOOGLE_STATE_COOKIE_NAME } from '@/lib/social/oauth-state'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const ORIGINAL_ENV = { ...process.env }

function callbackRequest(state = 'right', cookieState = 'right') {
  return new Request(`https://x.test/api/google-calendar/callback?code=c&state=${state}`, {
    headers: { cookie: `${GOOGLE_STATE_COOKIE_NAME}=${cookieState}` },
  })
}

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  signedIn = true
  supabaseMock = makeSupabaseMock()
  googleAccountUpserts.length = 0
  upsertShouldFail = false
  process.env.GOOGLE_CLIENT_ID = 'client-id'
  process.env.GOOGLE_CLIENT_SECRET = 'client-secret'
  process.env.NEXT_PUBLIC_SITE_URL = 'https://x.test'
  mockExchangeCode.mockReset().mockResolvedValue({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  mockGetUserEmail.mockReset().mockResolvedValue('owner@acme.test')
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe('GET /api/google-calendar/callback', () => {
  it('redirects back to the public site URL, not the internal request host', async () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://crm.public.test'
    const req = new Request('http://0.0.0.0:3000/api/google-calendar/callback?code=c&state=right', {
      headers: { cookie: `${GOOGLE_STATE_COOKIE_NAME}=right` },
    })
    const res = await GET(req)
    expect(res.headers.get('location')).toMatch(/^https:\/\/crm\.public\.test\/settings\?tab=google&connected=1/)
  })

  it('rejects when state does not match the cookie', async () => {
    const res = await GET(callbackRequest('wrong', 'right'))
    expect(res.headers.get('location')).toContain('error=state_mismatch')
    expect(mockExchangeCode).not.toHaveBeenCalled()
  })

  it('rejects when there is no state cookie at all', async () => {
    const req = new Request('https://x.test/api/google-calendar/callback?code=c&state=right')
    const res = await GET(req)
    expect(res.headers.get('location')).toContain('error=state_mismatch')
  })

  it('saves the connection with the encrypted refresh token on success', async () => {
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('connected=1')
    expect(googleAccountUpserts).toHaveLength(1)
    expect(googleAccountUpserts[0]).toMatchObject({
      account_id: 'acct-1',
      google_email: 'owner@acme.test',
      refresh_token: 'enc(refresh-1)',
      active: true,
    })
  })

  it('never touches availability fields on reconnect — only the connection columns are in the upsert payload', async () => {
    await GET(callbackRequest())
    const keys = Object.keys(googleAccountUpserts[0]!)
    expect(keys).not.toContain('timezone')
    expect(keys).not.toContain('work_days')
    expect(keys).not.toContain('open_time')
    expect(keys).not.toContain('close_time')
    expect(keys).not.toContain('slot_duration_minutes')
  })

  it('reports a database save failure as an error instead of a false "connected"', async () => {
    upsertShouldFail = true
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=connect_failed')
    expect(res.headers.get('location')).not.toContain('connected=1')
  })

  it('redirects with a generic error when the Google exchange throws, without writing anything', async () => {
    mockExchangeCode.mockRejectedValue(new Error('Google OAuth error: 400'))
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=connect_failed')
    expect(googleAccountUpserts).toHaveLength(0)
  })

  it('redirects with a not_configured error when GOOGLE_CLIENT_ID is missing, without calling Google', async () => {
    delete process.env.GOOGLE_CLIENT_ID
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=not_configured')
    expect(mockExchangeCode).not.toHaveBeenCalled()
  })

  it('returns 403 for a non-admin', async () => {
    callerRole = 'agent'
    const res = await GET(callbackRequest())
    expect(res.status).toBe(403)
  })

  it('returns 429 past the rate limit', async () => {
    for (let i = 0; i < 30; i++) await GET(callbackRequest())
    const res = await GET(callbackRequest())
    expect(res.status).toBe(429)
  })
})
