import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  config: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })),
    },
    from: vi.fn((table: string) => {
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'eq']) b[m] = vi.fn(() => b)
      b.maybeSingle = vi.fn(async () => ({
        data: table === 'profiles' ? { account_id: 'acct-1' } : h.config,
        error: null,
      }))
      return b
    }),
  })),
}))

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: vi.fn(() => 'plaintext-token'),
}))

vi.mock('@/lib/whatsapp/meta-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp/meta-api')>()
  return { ...actual, getSubscribedApps: vi.fn(), verifyPhoneNumber: vi.fn() }
})

import { GET } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { MetaApiError, getSubscribedApps, verifyPhoneNumber } from '@/lib/whatsapp/meta-api'

const subs = vi.mocked(getSubscribedApps)
const verify = vi.mocked(verifyPhoneNumber)

const OUR_WEBHOOK = 'https://crm.example.com/api/whatsapp/webhook'

function call() {
  return GET(new Request('http://localhost/api/whatsapp/config/verify-registration'))
}

beforeEach(() => {
  __resetRateLimitForTests()
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example.com')
  vi.stubEnv('META_APP_ID', '4503626783239538')
  h.config = {
    phone_number_id: '111222333',
    waba_id: '444555666',
    access_token: 'enc',
    registered_at: '2026-11-01T10:00:00.000Z',
    subscribed_apps_at: '2026-11-01T10:00:00.000Z',
    last_registration_error: null,
  }
  verify.mockReset()
  subs.mockReset()
  verify.mockResolvedValue({ id: '111222333' } as Awaited<ReturnType<typeof verifyPhoneNumber>>)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('GET /api/whatsapp/config/verify-registration — webhook override diagnostic', () => {
  it('keeps the existing response fields unchanged', async () => {
    subs.mockResolvedValue([{ whatsapp_business_api_data: { id: '4503626783239538' } }])
    const body = await (await call()).json()
    expect(body).toMatchObject({
      live: true,
      checks: {
        config_exists: true,
        token_decryptable: true,
        phone_metadata_ok: true,
        waba_subscribed_to_app: true,
        locally_marked_registered: true,
      },
      errors: [],
      last_registration_error: null,
      registered_at: '2026-11-01T10:00:00.000Z',
      subscribed_apps_at: '2026-11-01T10:00:00.000Z',
    })
  })

  it('our app entry with an override pointing here → override_matches true', async () => {
    subs.mockResolvedValue([
      { whatsapp_business_api_data: { id: '999' }, override_callback_uri: 'https://other.example/hook' },
      { whatsapp_business_api_data: { id: '4503626783239538' }, override_callback_uri: OUR_WEBHOOK },
    ])
    const body = await (await call()).json()
    expect(body.override_callback_uri).toBe(OUR_WEBHOOK)
    expect(body.override_matches).toBe(true)
  })

  it('override pointing elsewhere → override_matches false', async () => {
    subs.mockResolvedValue([
      {
        whatsapp_business_api_data: { id: '4503626783239538' },
        override_callback_uri: 'https://leadflow.example/webhook',
      },
    ])
    const body = await (await call()).json()
    expect(body.override_callback_uri).toBe('https://leadflow.example/webhook')
    expect(body.override_matches).toBe(false)
  })

  it('our app entry without an override → override_callback_uri null, override_matches false', async () => {
    subs.mockResolvedValue([{ whatsapp_business_api_data: { id: '4503626783239538' } }])
    const body = await (await call()).json()
    expect(body.override_callback_uri).toBeNull()
    expect(body.override_matches).toBe(false)
  })

  it('a single entry from another app (own-app manual token) is treated as ours', async () => {
    subs.mockResolvedValue([
      { whatsapp_business_api_data: { id: '123' }, override_callback_uri: OUR_WEBHOOK },
    ])
    const body = await (await call()).json()
    expect(body.override_callback_uri).toBe(OUR_WEBHOOK)
    expect(body.override_matches).toBe(true)
  })

  it('several entries and none is ours → both null (undetermined)', async () => {
    subs.mockResolvedValue([
      { whatsapp_business_api_data: { id: '123' }, override_callback_uri: OUR_WEBHOOK },
      { whatsapp_business_api_data: { id: '456' } },
    ])
    const body = await (await call()).json()
    expect(body.override_callback_uri).toBeNull()
    expect(body.override_matches).toBeNull()
  })

  it('subscribed_apps call fails → both null', async () => {
    subs.mockRejectedValue(new MetaApiError('nope', { code: 100, httpStatus: 400 }))
    const body = await (await call()).json()
    expect(body.checks.waba_subscribed_to_app).toBeNull()
    expect(body.override_callback_uri).toBeNull()
    expect(body.override_matches).toBeNull()
  })

  it('no waba_id → both null', async () => {
    h.config = { ...h.config, waba_id: null }
    const body = await (await call()).json()
    expect(subs).not.toHaveBeenCalled()
    expect(body.override_callback_uri).toBeNull()
    expect(body.override_matches).toBeNull()
  })
})
