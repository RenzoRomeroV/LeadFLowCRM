import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'
let signedIn = true
const socialAccountUpserts: Record<string, unknown>[] = []
const socialAccountDeletes: { eqCalls: [string, unknown][] }[] = []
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
    const eqCalls: [string, unknown][] = []
    b.select = vi.fn(() => b)
    b.eq = vi.fn((col: string, val: unknown) => {
      eqCalls.push([col, val])
      return b
    })
    b.neq = vi.fn(() => b)
    b.maybeSingle = vi.fn(async () => result())
    b.upsert = vi.fn(async (row: Record<string, unknown>) => {
      if (table === 'social_accounts') {
        socialAccountUpserts.push(row)
        if (upsertShouldFail) return { data: null, error: { message: 'upsert failed' } }
      }
      return { data: null, error: null }
    })
    b.delete = vi.fn(() => {
      if (table === 'social_accounts') socialAccountDeletes.push({ eqCalls })
      return b
    })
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

vi.mock('@/lib/whatsapp/encryption', () => ({
  encrypt: vi.fn((plain: string) => `enc(${plain})`),
}))

const mockExchangeCode = vi.fn()
const mockExchangeLongLivedToken = vi.fn()
const mockListPages = vi.fn()
const mockGetLinkedInstagramAccount = vi.fn()
const mockListPermissions = vi.fn()
const mockListSelectedPageIds = vi.fn()
const mockGetPage = vi.fn()
vi.mock('@/lib/social/meta-api', () => ({
  listSelectedPageIds: (...args: unknown[]) => mockListSelectedPageIds(...args),
  getPage: (...args: unknown[]) => mockGetPage(...args),
  exchangeCode: (...args: unknown[]) => mockExchangeCode(...args),
  exchangeLongLivedToken: (...args: unknown[]) => mockExchangeLongLivedToken(...args),
  listPages: (...args: unknown[]) => mockListPages(...args),
  listPermissions: (...args: unknown[]) => mockListPermissions(...args),
  getLinkedInstagramAccount: (...args: unknown[]) => mockGetLinkedInstagramAccount(...args),
}))

import { GET } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const ORIGINAL_ENV = { ...process.env }

function callbackRequest(state = 'right', cookieState = 'right') {
  return new Request(`https://x.test/api/social/callback?code=c&state=${state}`, {
    headers: { cookie: `social_oauth_state=${cookieState}` },
  })
}

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  signedIn = true
  supabaseMock = makeSupabaseMock()
  socialAccountUpserts.length = 0
  socialAccountDeletes.length = 0
  upsertShouldFail = false
  process.env.META_APP_ID = 'app-id'
  process.env.META_APP_SECRET = 'app-secret'
  process.env.NEXT_PUBLIC_SITE_URL = 'https://x.test'
  mockExchangeCode.mockReset().mockResolvedValue('short-lived-user-token')
  mockExchangeLongLivedToken.mockReset().mockResolvedValue('long-lived-user-token')
  mockListPages.mockReset().mockResolvedValue([{ id: 'pg1', name: 'Acme Page', access_token: 'pg-token' }])
  mockGetLinkedInstagramAccount.mockReset().mockResolvedValue({ id: 'ig1', username: 'acme' })
  mockListPermissions.mockReset().mockResolvedValue({ granted: ['pages_show_list'], declined: [] })
  mockListSelectedPageIds.mockReset().mockResolvedValue([])
  mockGetPage.mockReset().mockResolvedValue(null)
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe('GET /api/social/callback', () => {
  it('rejects when state does not match the cookie', async () => {
    const res = await GET(callbackRequest('wrong', 'right'))
    expect(res.headers.get('location')).toContain('error=state_mismatch')
    expect(mockExchangeCode).not.toHaveBeenCalled()
  })

  it('rejects when there is no state cookie at all', async () => {
    const req = new Request('https://x.test/api/social/callback?code=c&state=right')
    const res = await GET(req)
    expect(res.headers.get('location')).toContain('error=state_mismatch')
  })

  it('exchanges for a long-lived user token and lists pages with it, so the stored Page token does not expire in ~1h', async () => {
    await GET(callbackRequest())
    expect(mockExchangeLongLivedToken).toHaveBeenCalledWith(
      expect.objectContaining({ shortLivedToken: 'short-lived-user-token' }),
    )
    expect(mockListPages).toHaveBeenCalledWith('long-lived-user-token')
  })

  it('saves facebook + instagram rows on a full success', async () => {
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('connected=1')
    expect(socialAccountUpserts).toHaveLength(2)
    expect(socialAccountUpserts.map((r) => r.platform).sort()).toEqual(['facebook', 'instagram'])
  })

  it('saves only the facebook row, and clears any stale instagram row, when there is no linked Instagram account', async () => {
    mockGetLinkedInstagramAccount.mockResolvedValue(null)
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('connected=1')
    expect(socialAccountUpserts).toHaveLength(1)
    expect(socialAccountUpserts[0].platform).toBe('facebook')
    expect(socialAccountDeletes).toHaveLength(1)
    expect(socialAccountDeletes[0].eqCalls).toContainEqual(['platform', 'instagram'])
  })

  it('redirects with an error when the user has no Facebook Pages, without writing anything', async () => {
    mockListPages.mockResolvedValue([])
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=no_pages')
    expect(socialAccountUpserts).toHaveLength(0)
  })

  // A Page owned by a business portfolio is not listed by /me/accounts
  // (that needs business_management), but the Page picked in the dialog is
  // in the token's granular scopes and can be read directly.
  it('connects the Page picked in the dialog when /me/accounts is empty', async () => {
    mockListPages.mockResolvedValue([])
    mockListSelectedPageIds.mockResolvedValue(['772439622630426'])
    mockGetPage.mockResolvedValue({ id: '772439622630426', name: 'Solmit Sac Bic', access_token: 'pg-token' })
    const res = await GET(callbackRequest())
    expect(mockListSelectedPageIds).toHaveBeenCalledWith({
      userAccessToken: 'long-lived-user-token',
      appId: 'app-id',
      appSecret: 'app-secret',
    })
    expect(mockGetPage).toHaveBeenCalledWith('772439622630426', 'long-lived-user-token')
    expect(res.headers.get('location')).toContain('connected=1')
    const fb = socialAccountUpserts.find((r) => r.platform === 'facebook')
    expect(fb?.external_id).toBe('772439622630426')
    expect(fb?.access_token).toBe('enc(pg-token)')
  })

  it('still reports no_pages when the dialog selection cannot be read', async () => {
    mockListPages.mockResolvedValue([])
    mockListSelectedPageIds.mockRejectedValue(new Error('debug_token failed'))
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=no_pages')
    expect(socialAccountUpserts).toHaveLength(0)
  })

  it('says the page permission was not given when pages_show_list is missing from the grant', async () => {
    mockListPages.mockResolvedValue([])
    mockListPermissions.mockResolvedValue({ granted: ['public_profile'], declined: ['pages_show_list'] })
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=pages_declined')
    expect(socialAccountUpserts).toHaveLength(0)
  })

  it('still reports no_pages when the permissions lookup itself fails', async () => {
    mockListPages.mockResolvedValue([])
    mockListPermissions.mockRejectedValue(new Error('boom'))
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=no_pages')
  })

  it('replaces the existing row instead of duplicating it on reconnect', async () => {
    mockListPages.mockResolvedValue([{ id: 'pg-new', name: 'New Page', access_token: 'pg-token' }])
    mockGetLinkedInstagramAccount.mockResolvedValue(null)
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('connected=1')
    expect(socialAccountUpserts).toHaveLength(1)
    expect(socialAccountUpserts[0].external_id).toBe('pg-new')
  })

  it('reports a database save failure as an error instead of a false "connected", and stops before the instagram write', async () => {
    upsertShouldFail = true
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=connect_failed')
    expect(res.headers.get('location')).not.toContain('connected=1')
    expect(socialAccountUpserts).toHaveLength(1) // facebook attempted; instagram never reached
  })

  it('redirects with a generic error when Meta exchange throws, without writing anything', async () => {
    mockExchangeCode.mockRejectedValue(new Error('Meta API error: 400'))
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=connect_failed')
    expect(socialAccountUpserts).toHaveLength(0)
  })

  it('redirects with a not_configured error when META_APP_ID is missing, without calling Meta', async () => {
    delete process.env.META_APP_ID
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).toContain('error=not_configured')
    expect(mockExchangeCode).not.toHaveBeenCalled()
  })

  // Production sets META_APP_SECRET to several comma-separated secrets (one
  // per App whose webhooks we verify). The OAuth exchange must use only the
  // first one (the platform App's, same as Embedded Signup), never the list.
  it('exchanges the code with the first secret when META_APP_SECRET lists several', async () => {
    process.env.META_APP_SECRET = 'platform-secret, other-app-secret ,third'
    await GET(callbackRequest())
    expect(mockExchangeCode).toHaveBeenCalledWith(
      expect.objectContaining({ appSecret: 'platform-secret' }),
    )
    expect(mockExchangeLongLivedToken).toHaveBeenCalledWith(
      expect.objectContaining({ appSecret: 'platform-secret' }),
    )
  })

  // Behind Docker/nginx the request URL is the container's bind address
  // (http://0.0.0.0:3000); the browser must be sent to the public site.
  it('redirects back to the public site URL, not the internal request host', async () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://crm.public.test'
    const req = new Request('http://0.0.0.0:3000/api/social/callback?code=c&state=right', {
      headers: { cookie: 'social_oauth_state=right' },
    })
    const res = await GET(req)
    expect(res.headers.get('location')).toMatch(/^https:\/\/crm\.public\.test\/settings\?tab=social&connected=1/)
  })

  it('marks the redirect as a popup result when the flow started in a popup', async () => {
    const req = new Request('https://x.test/api/social/callback?code=c&state=right', {
      headers: { cookie: 'social_oauth_state=right; social_oauth_popup=1' },
    })
    const res = await GET(req)
    expect(res.headers.get('location')).toContain('connected=1')
    expect(res.headers.get('location')).toContain('popup=1')
  })

  it('does not mark a full-page connect as a popup', async () => {
    const res = await GET(callbackRequest())
    expect(res.headers.get('location')).not.toContain('popup=1')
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
