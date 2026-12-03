import { beforeEach, describe, expect, it, vi } from 'vitest'

const inserts: Record<string, unknown>[] = []
const updates: Record<string, unknown>[] = []

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => {
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'neq']) b[m] = vi.fn(() => b)
      b.maybeSingle = vi.fn(async () => ({ data: null, error: null }))
      return b
    }),
  })),
}))

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: vi.fn(() => 'plaintext-token'),
  encrypt: vi.fn(() => 'enc-token'),
}))

const meta = vi.hoisted(() => ({
  verifyPhoneNumber: vi.fn(),
  listWabaPhoneNumbers: vi.fn(),
  registerPhoneNumber: vi.fn(),
  subscribeWabaToApp: vi.fn(),
}))
vi.mock('@/lib/whatsapp/meta-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/whatsapp/meta-api')>(
    '@/lib/whatsapp/meta-api',
  )
  return { ...actual, ...meta }
})

import { MetaApiError } from '@/lib/whatsapp/meta-api'
import { saveWhatsAppConnection, type SaveConnectionInput } from './save-connection'

function makeSupabase(existing: Record<string, unknown> | null = null) {
  const b: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'neq']) b[m] = vi.fn(() => b)
  b.insert = vi.fn((row: Record<string, unknown>) => {
    inserts.push(row)
    return b
  })
  b.update = vi.fn((row: Record<string, unknown>) => {
    updates.push(row)
    return b
  })
  b.maybeSingle = vi.fn(async () => ({ data: existing, error: null }))
  b.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null })
  return { from: vi.fn(() => b) } as unknown as SaveConnectionInput['supabase']
}

function input(overrides: Partial<SaveConnectionInput> = {}): SaveConnectionInput {
  return {
    supabase: makeSupabase(),
    accountId: 'acct-1',
    userId: 'user-1',
    phoneNumberId: '111222333',
    wabaId: '444555666',
    accessToken: 'tok',
    verifyToken: undefined,
    pin: '123456',
    source: 'manual',
    ...overrides,
  }
}

const OVERRIDE = {
  callbackUri: 'https://crm.example/api/whatsapp/webhook',
  verifyToken: 'platform-vt',
}

function registerFails(code: number) {
  meta.registerPhoneNumber.mockRejectedValueOnce(
    new MetaApiError('pin mismatch', { code, httpStatus: 400 }),
  )
}

beforeEach(() => {
  inserts.length = 0
  updates.length = 0
  for (const fn of Object.values(meta)) fn.mockReset()
  meta.verifyPhoneNumber.mockResolvedValue({ id: '111222333', display_phone_number: '+1 555 0100' })
  meta.listWabaPhoneNumbers.mockResolvedValue([{ id: '111222333' }])
  meta.registerPhoneNumber.mockResolvedValue({ success: true })
  meta.subscribeWabaToApp.mockResolvedValue({ success: true })
})

describe('saveWhatsAppConnection webhook override', () => {
  it('with webhookOverride, makes only the override subscribe (a plain one would wipe the override)', async () => {
    await saveWhatsAppConnection(input({ source: 'embedded_signup', webhookOverride: OVERRIDE }))

    expect(meta.subscribeWabaToApp).toHaveBeenCalledTimes(1)
    expect(meta.subscribeWabaToApp.mock.calls[0][0]).toEqual({
      wabaId: '444555666',
      accessToken: 'tok',
      overrideCallbackUri: 'https://crm.example/api/whatsapp/webhook',
      verifyToken: 'platform-vt',
    })
  })

  it('without webhookOverride, subscribes once with no override', async () => {
    await saveWhatsAppConnection(input())

    expect(meta.subscribeWabaToApp).toHaveBeenCalledTimes(1)
    expect(meta.subscribeWabaToApp.mock.calls[0][0]).not.toHaveProperty('overrideCallbackUri')
  })

  it('a failing override subscribe fails the connect with step subscribe_waba', async () => {
    meta.subscribeWabaToApp.mockRejectedValueOnce(
      new MetaApiError('bad uri', { code: 100, httpStatus: 400 }),
    )

    const res = await saveWhatsAppConnection(
      input({ source: 'embedded_signup', webhookOverride: OVERRIDE }),
    )

    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(res.body.meta).toMatchObject({ step: 'subscribe_waba' })
    expect(inserts).toHaveLength(0)
  })
})

describe('saveWhatsAppConnection pin_required', () => {
  it.each([133005, 136025])(
    'embedded_signup + register error %s → saved, disconnected, pin_required',
    async (code) => {
      registerFails(code)

      const res = await saveWhatsAppConnection(input({ source: 'embedded_signup' }))

      expect(res.status).toBe(200)
      expect(res.body.saved).toBe(true)
      expect(res.body.pin_required).toBe(true)
      expect(inserts).toHaveLength(1)
      expect(inserts[0]).toMatchObject({ status: 'disconnected' })
    },
  )

  it('manual + register error 133005 → no pin_required key', async () => {
    registerFails(133005)

    const res = await saveWhatsAppConnection(input())

    expect(res.status).toBe(200)
    expect(res.body.saved).toBe(true)
    expect(res.body).not.toHaveProperty('pin_required')
  })

  it('embedded_signup + register error 100 → no pin_required', async () => {
    registerFails(100)

    const res = await saveWhatsAppConnection(input({ source: 'embedded_signup' }))

    expect(res.body.saved).toBe(true)
    expect(res.body).not.toHaveProperty('pin_required')
  })
})

describe('saveWhatsAppConnection re-run on an already-registered number', () => {
  const REGISTERED_AT = '2026-11-01T10:00:00.000Z'
  const existingRow = {
    id: 'row-1',
    registered_at: REGISTERED_AT,
    phone_number_id: '111222333',
    verify_token: 'enc-old-vt',
  }

  it('embedded_signup + same registered number → no /register, stays connected, registered_at kept', async () => {
    const res = await saveWhatsAppConnection(
      input({
        supabase: makeSupabase(existingRow),
        source: 'embedded_signup',
        pin: '987654',
        webhookOverride: OVERRIDE,
      }),
    )

    expect(meta.registerPhoneNumber).not.toHaveBeenCalled()
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ success: true, saved: true, registered: true })
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({
      status: 'connected',
      registered_at: REGISTERED_AT,
      last_registration_error: null,
    })
  })

  it('embedded_signup + a different number → still registers with the PIN', async () => {
    await saveWhatsAppConnection(
      input({
        supabase: makeSupabase({ ...existingRow, phone_number_id: '999999999' }),
        source: 'embedded_signup',
        pin: '987654',
        webhookOverride: OVERRIDE,
      }),
    )

    expect(meta.registerPhoneNumber).toHaveBeenCalledTimes(1)
  })

  it('manual + same registered number + a PIN → still re-registers (unchanged behavior)', async () => {
    await saveWhatsAppConnection(input({ supabase: makeSupabase(existingRow), pin: '987654' }))

    expect(meta.registerPhoneNumber).toHaveBeenCalledTimes(1)
  })
})
