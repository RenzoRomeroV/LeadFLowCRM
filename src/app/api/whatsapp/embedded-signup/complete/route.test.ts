import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  role: 'admin' as 'admin' | 'agent',
  claimedWaba: null as { account_id: string } | null,
  claimedWabaError: null as { message: string } | null,
  // When set, models the real table: several foreign rows make an
  // unlimited `.maybeSingle()` fail with PGRST116, like PostgREST does.
  claimedWabaRows: null as Array<{ account_id: string }> | null,
  adminLookups: [] as Array<{ table: string; filters: Array<[string, string, unknown]> }>,
}))

vi.mock('@/lib/auth/account', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth/account')>()
  return {
    ...actual,
    requireRole: vi.fn(async () => {
      if (h.role !== 'admin') throw new actual.ForbiddenError('Requires admin')
      return { supabase: { from: vi.fn() }, accountId: 'acct-1', userId: 'user-1' }
    }),
  }
})

vi.mock('@/lib/whatsapp/embedded-signup', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp/embedded-signup')>()
  return {
    ...actual,
    exchangeEmbeddedSignupCode: vi.fn(),
    discoverWabaIds: vi.fn(),
    fetchWabaOwnerBusinessId: vi.fn(),
  }
})

vi.mock('@/lib/whatsapp/meta-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp/meta-api')>()
  return { ...actual, listWabaPhoneNumbers: vi.fn() }
})

vi.mock('@/lib/whatsapp/save-connection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp/save-connection')>()
  return {
    ...actual,
    saveWhatsAppConnection: vi.fn(),
    supabaseAdmin: vi.fn(() => ({
      from: (table: string) => {
        const lookup = { table, filters: [] as Array<[string, string, unknown]> }
        h.adminLookups.push(lookup)
        const b: Record<string, unknown> = {}
        b.select = vi.fn(() => b)
        b.eq = vi.fn((col: string, v: unknown) => {
          lookup.filters.push(['eq', col, v])
          return b
        })
        b.neq = vi.fn((col: string, v: unknown) => {
          lookup.filters.push(['neq', col, v])
          return b
        })
        let limitN: number | null = null
        b.limit = vi.fn((n: number) => {
          limitN = n
          return b
        })
        b.maybeSingle = vi.fn(async () => {
          if (h.claimedWabaRows) {
            const rows = limitN == null ? h.claimedWabaRows : h.claimedWabaRows.slice(0, limitN)
            if (rows.length > 1) {
              return { data: null, error: { code: 'PGRST116', message: 'multiple rows' } }
            }
            return { data: rows[0] ?? null, error: null }
          }
          return { data: h.claimedWaba, error: h.claimedWabaError }
        })
        return b
      },
    })),
  }
})

import { POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import {
  discoverWabaIds,
  exchangeEmbeddedSignupCode,
  fetchWabaOwnerBusinessId,
} from '@/lib/whatsapp/embedded-signup'
import { MetaApiError, listWabaPhoneNumbers } from '@/lib/whatsapp/meta-api'
import { saveWhatsAppConnection } from '@/lib/whatsapp/save-connection'
import { sealPendingSession } from '@/lib/whatsapp/embedded-signup-session'

const exchange = vi.mocked(exchangeEmbeddedSignupCode)
const discover = vi.mocked(discoverWabaIds)
const ownerOf = vi.mocked(fetchWabaOwnerBusinessId)
const listNumbers = vi.mocked(listWabaPhoneNumbers)
const save = vi.mocked(saveWhatsAppConnection)

const WABA = '444555666'
const PHONE_A = { id: '111222333', display_phone_number: '+1 555 0100', verified_name: 'Acme' }
const PHONE_B = { id: '777888999', display_phone_number: '+1 555 0199', verified_name: 'Acme 2' }
const SAVE_OK = { status: 200, body: { success: true, saved: true, registered: true } }

function call(body: Record<string, unknown>, cookie?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (cookie) headers.cookie = `wa_es_pending=${encodeURIComponent(cookie)}`
  return POST(
    new NextRequest('http://localhost/api/whatsapp/embedded-signup/complete', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  )
}

function validCookie(accountId = 'acct-1', now = Date.now()) {
  return sealPendingSession({ accountId, wabaId: WABA, accessToken: 'EAAB-user-token' }, now)
}

beforeEach(() => {
  __resetRateLimitForTests()
  h.role = 'admin'
  h.claimedWaba = null
  h.claimedWabaError = null
  h.claimedWabaRows = null
  h.adminLookups = []
  vi.stubEnv('META_APP_ID', '4503626783239538')
  vi.stubEnv('META_APP_SECRET', 'app-secret-one,app-secret-two')
  vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', 'platform-verify-token')
  vi.stubEnv('META_PLATFORM_BUSINESS_ID', '')
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example.com')
  exchange.mockResolvedValue('EAAB-user-token')
  discover.mockResolvedValue([WABA])
  ownerOf.mockResolvedValue('999000111')
  listNumbers.mockResolvedValue([PHONE_A])
  save.mockResolvedValue(SAVE_OK)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('POST /api/whatsapp/embedded-signup/complete — first call (code)', () => {
  it('one WABA and one number: saves with the discovered ids and the embedded_signup options', async () => {
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(SAVE_OK.body)

    expect(exchange).toHaveBeenCalledWith({
      appId: '4503626783239538',
      appSecret: 'app-secret-one',
      code: 'meta-code',
    })
    expect(save).toHaveBeenCalledTimes(1)
    const input = save.mock.calls[0][0]
    expect(input.phoneNumberId).toBe(PHONE_A.id)
    expect(input.wabaId).toBe(WABA)
    expect(input.accessToken).toBe('EAAB-user-token')
    expect(input.accountId).toBe('acct-1')
    expect(input.userId).toBe('user-1')
    expect(input.source).toBe('embedded_signup')
    expect(input.webhookOverride?.callbackUri).toBe('https://crm.example.com/api/whatsapp/webhook')
    expect(input.webhookOverride?.callbackUri.endsWith('/api/whatsapp/webhook')).toBe(true)
    expect(input.webhookOverride?.verifyToken).toBe('platform-verify-token')
    expect(input.pin).toMatch(/^\d{6}$/)
    expect(input.verifyToken).toMatch(/^[0-9a-f]{64}$/)
  })

  it('passes the save status/body through as-is (pin_required included)', async () => {
    const body = { success: false, saved: true, registered: false, error: 'PIN', pin_required: true }
    save.mockResolvedValue({ status: 200, body })
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(body)
  })

  it('passes a non-200 save result through as-is', async () => {
    save.mockResolvedValue({ status: 409, body: { error: 'number elsewhere' } })
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'number elsewhere' })
  })

  it('a foreign waba_id hint with one discovered WABA uses the discovered one', async () => {
    const res = await call({ code: 'meta-code', waba_id: '000000001' })
    expect(res.status).toBe(200)
    expect(listNumbers).toHaveBeenCalledWith({ wabaId: WABA, accessToken: 'EAAB-user-token' })
    expect(save.mock.calls[0][0].wabaId).toBe(WABA)
  })

  it('zero WABAs → 422 no_waba', async () => {
    discover.mockResolvedValue([])
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(422)
    const body = await res.json()
    expect(body.reason).toBe('no_waba')
    expect(typeof body.error).toBe('string')
    expect(save).not.toHaveBeenCalled()
  })

  it('several WABAs without a hint → 422 multiple_wabas', async () => {
    discover.mockResolvedValue([WABA, '123123123'])
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(422)
    expect((await res.json()).reason).toBe('multiple_wabas')
    expect(save).not.toHaveBeenCalled()
  })

  it('zero numbers → 422 no_phone_number', async () => {
    listNumbers.mockResolvedValue([])
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(422)
    expect((await res.json()).reason).toBe('no_phone_number')
    expect(save).not.toHaveBeenCalled()
  })

  it('two numbers without a hint → needs_phone_choice + pending cookie, no save', async () => {
    listNumbers.mockResolvedValue([PHONE_A, PHONE_B])
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      needs_phone_choice: true,
      phone_numbers: [PHONE_A, PHONE_B],
    })
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('wa_es_pending=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toMatch(/SameSite=lax/i)
    expect(setCookie).toContain('Path=/api/whatsapp/embedded-signup')
    expect(setCookie).toContain('Max-Age=600')
    expect(setCookie).not.toContain('EAAB-user-token')
    expect(save).not.toHaveBeenCalled()
  })

  it('two numbers with a valid phone_number_id hint → saves that number', async () => {
    listNumbers.mockResolvedValue([PHONE_A, PHONE_B])
    const res = await call({ code: 'meta-code', phone_number_id: PHONE_B.id })
    expect(res.status).toBe(200)
    expect(save.mock.calls[0][0].phoneNumberId).toBe(PHONE_B.id)
  })

  it('the exchange is rejected (reused code) → 400 with meta.step exchange_code', async () => {
    exchange.mockRejectedValue(
      new MetaApiError('This authorization code has been used.', {
        code: 100,
        subcode: 36009,
        type: 'OAuthException',
        httpStatus: 400,
        fbtraceId: 'trace-1',
      }),
    )
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(typeof body.error).toBe('string')
    expect(body.meta.step).toBe('exchange_code')
    expect(body.meta.fbtrace_id).toBe('trace-1')
    expect(save).not.toHaveBeenCalled()
  })

  it('the exchange answers without access_token (plain Error) → shaped { error, meta } exchange_code', async () => {
    exchange.mockRejectedValue(new Error('Meta did not return an access_token'))
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(typeof body.error).toBe('string')
    expect(body.meta.step).toBe('exchange_code')
    expect(save).not.toHaveBeenCalled()
  })

  it('discovery fails → { error, meta } with step discover_waba', async () => {
    discover.mockRejectedValue(
      new MetaApiError('Invalid OAuth access token.', { code: 190, httpStatus: 400 }),
    )
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(400)
    expect((await res.json()).meta.step).toBe('discover_waba')
  })

  it('listing numbers fails → { error, meta } with step waba_phone_numbers', async () => {
    listNumbers.mockRejectedValue(new MetaApiError('Temporary', { code: 2, httpStatus: 500 }))
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(502)
    expect((await res.json()).meta.step).toBe('waba_phone_numbers')
  })

  it('missing META_WEBHOOK_VERIFY_TOKEN → 503 not_configured', async () => {
    vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', '')
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(503)
    expect((await res.json()).reason).toBe('not_configured')
    expect(exchange).not.toHaveBeenCalled()
  })

  it('missing META_APP_ID or app secret → 503 not_configured', async () => {
    vi.stubEnv('META_APP_ID', '')
    expect((await call({ code: 'meta-code' })).status).toBe(503)
    vi.stubEnv('META_APP_ID', '4503626783239538')
    vi.stubEnv('META_APP_SECRET', '')
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(503)
    expect((await res.json()).reason).toBe('not_configured')
  })

  it('no code and no session → 400 code_required', async () => {
    const res = await call({})
    expect(res.status).toBe(400)
    expect((await res.json()).reason).toBe('code_required')
    expect(exchange).not.toHaveBeenCalled()
  })
})

describe('platform portfolio lock', () => {
  it('WABA owned by META_PLATFORM_BUSINESS_ID → 422 platform_portfolio, no save, no cookie', async () => {
    vi.stubEnv('META_PLATFORM_BUSINESS_ID', '1289168282893299')
    ownerOf.mockResolvedValue('1289168282893299')
    listNumbers.mockResolvedValue([PHONE_A, PHONE_B])
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(422)
    expect((await res.json()).reason).toBe('platform_portfolio')
    expect(ownerOf).toHaveBeenCalledWith({ wabaId: WABA, accessToken: 'EAAB-user-token' })
    expect(save).not.toHaveBeenCalled()
    expect(listNumbers).not.toHaveBeenCalled()
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('another owner → continues normally', async () => {
    vi.stubEnv('META_PLATFORM_BUSINESS_ID', '1289168282893299')
    ownerOf.mockResolvedValue('555555555')
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(200)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('without the variable → owner is not fetched and it continues normally', async () => {
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(200)
    expect(ownerOf).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('owner lookup fails → { error, meta } with step discover_waba', async () => {
    vi.stubEnv('META_PLATFORM_BUSINESS_ID', '1289168282893299')
    ownerOf.mockRejectedValue(new MetaApiError('Temporary', { code: 2, httpStatus: 500 }))
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(502)
    expect((await res.json()).meta.step).toBe('discover_waba')
    expect(save).not.toHaveBeenCalled()
  })
})

describe('WABA claimed by another account lock', () => {
  it('a whatsapp_config row with this waba_id and another account → 409 waba_linked_elsewhere', async () => {
    h.claimedWaba = { account_id: 'acct-other' }
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.reason).toBe('waba_linked_elsewhere')
    expect(typeof body.error).toBe('string')
    expect(save).not.toHaveBeenCalled()
    expect(listNumbers).not.toHaveBeenCalled()
    expect(h.adminLookups).toEqual([
      {
        table: 'whatsapp_config',
        filters: [
          ['eq', 'waba_id', WABA],
          ['neq', 'account_id', 'acct-1'],
        ],
      },
    ])
  })

  it('two foreign rows share this WABA → 409 waba_linked_elsewhere (not a PGRST116 500)', async () => {
    h.claimedWabaRows = [{ account_id: 'acct-other' }, { account_id: 'acct-third' }]
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(409)
    expect((await res.json()).reason).toBe('waba_linked_elsewhere')
    expect(save).not.toHaveBeenCalled()
  })

  it('same account (reconnect): no foreign row → continues normally', async () => {
    h.claimedWaba = null
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(200)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('the lookup errors → 500 shaped error, no save', async () => {
    h.claimedWabaError = { message: 'db down' }
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(500)
    expect(typeof (await res.json()).error).toBe('string')
    expect(save).not.toHaveBeenCalled()
  })

  it('runs after the platform portfolio lock', async () => {
    vi.stubEnv('META_PLATFORM_BUSINESS_ID', '1289168282893299')
    ownerOf.mockResolvedValue('1289168282893299')
    h.claimedWaba = { account_id: 'acct-other' }
    const res = await call({ code: 'meta-code' })
    expect((await res.json()).reason).toBe('platform_portfolio')
    expect(h.adminLookups).toHaveLength(0)
  })
})

describe('second call (pending cookie, no code)', () => {
  it('valid cookie and a phone_number_id from the list → saves and clears the cookie', async () => {
    listNumbers.mockResolvedValue([PHONE_A, PHONE_B])
    const res = await call({ phone_number_id: PHONE_B.id }, validCookie())
    expect(res.status).toBe(200)
    expect(exchange).not.toHaveBeenCalled()
    expect(discover).not.toHaveBeenCalled()
    expect(listNumbers).toHaveBeenCalledWith({ wabaId: WABA, accessToken: 'EAAB-user-token' })
    expect(save).toHaveBeenCalledTimes(1)
    const input = save.mock.calls[0][0]
    expect(input.phoneNumberId).toBe(PHONE_B.id)
    expect(input.wabaId).toBe(WABA)
    expect(input.accessToken).toBe('EAAB-user-token')
    expect(input.source).toBe('embedded_signup')
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('wa_es_pending=')
    expect(setCookie).toContain('Max-Age=0')
    expect(setCookie).toContain('Path=/api/whatsapp/embedded-signup')
  })

  it('the round trip works with the cookie the first call set', async () => {
    listNumbers.mockResolvedValue([PHONE_A, PHONE_B])
    const first = await call({ code: 'meta-code' })
    const raw = first.headers.get('set-cookie') ?? ''
    const value = decodeURIComponent(/wa_es_pending=([^;]+)/.exec(raw)![1])
    const res = await call({ phone_number_id: PHONE_A.id }, value)
    expect(res.status).toBe(200)
    expect(save.mock.calls[0][0].phoneNumberId).toBe(PHONE_A.id)
  })

  it('a phone_number_id that is not in the WABA → 422 no_phone_number', async () => {
    listNumbers.mockResolvedValue([PHONE_A, PHONE_B])
    const res = await call({ phone_number_id: '000000009' }, validCookie())
    expect(res.status).toBe(422)
    expect((await res.json()).reason).toBe('no_phone_number')
    expect(save).not.toHaveBeenCalled()
  })

  it('a cookie from another account → 422 session_expired', async () => {
    const res = await call({ phone_number_id: PHONE_A.id }, validCookie('acct-other'))
    expect(res.status).toBe(422)
    expect((await res.json()).reason).toBe('session_expired')
    expect(save).not.toHaveBeenCalled()
  })

  it('an expired cookie → 422 session_expired', async () => {
    const res = await call(
      { phone_number_id: PHONE_A.id },
      validCookie('acct-1', Date.now() - 601_000),
    )
    expect(res.status).toBe(422)
    expect((await res.json()).reason).toBe('session_expired')
    expect(save).not.toHaveBeenCalled()
  })

  it('the WABA got claimed by another account in between → 409 waba_linked_elsewhere', async () => {
    h.claimedWaba = { account_id: 'acct-other' }
    listNumbers.mockResolvedValue([PHONE_A, PHONE_B])
    const res = await call({ phone_number_id: PHONE_A.id }, validCookie())
    expect(res.status).toBe(409)
    expect((await res.json()).reason).toBe('waba_linked_elsewhere')
    expect(save).not.toHaveBeenCalled()
  })

  it('re-runs the platform portfolio lock with the session WABA', async () => {
    vi.stubEnv('META_PLATFORM_BUSINESS_ID', '1289168282893299')
    ownerOf.mockResolvedValue('1289168282893299')
    const res = await call({ phone_number_id: PHONE_A.id }, validCookie())
    expect(res.status).toBe(422)
    expect((await res.json()).reason).toBe('platform_portfolio')
    expect(ownerOf).toHaveBeenCalledWith({ wabaId: WABA, accessToken: 'EAAB-user-token' })
    expect(save).not.toHaveBeenCalled()
  })
})

describe('auth', () => {
  it('a non-admin role → 403 via toErrorResponse', async () => {
    h.role = 'agent'
    const res = await call({ code: 'meta-code' })
    expect(res.status).toBe(403)
    expect(exchange).not.toHaveBeenCalled()
  })
})
