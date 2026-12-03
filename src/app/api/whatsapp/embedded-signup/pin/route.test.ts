import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({
  role: 'admin' as 'admin' | 'agent',
  row: null as Record<string, unknown> | null,
  selectError: null as { message: string } | null,
  updateError: null as { message: string } | null,
  updates: [] as Array<{ table: string; values: Record<string, unknown>; filters: Array<[string, unknown]> }>,
  selectFilters: [] as Array<[string, unknown]>,
}))

vi.mock('@/lib/auth/account', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth/account')>()
  return {
    ...actual,
    requireRole: vi.fn(async () => {
      if (h.role !== 'admin') throw new actual.ForbiddenError('Requires admin')
      return {
        supabase: {
          from: (table: string) => ({
            select: () => {
              const b: Record<string, unknown> = {}
              b.eq = (col: string, v: unknown) => {
                h.selectFilters.push([col, v])
                return b
              }
              b.maybeSingle = async () => ({ data: h.row, error: h.selectError })
              return b
            },
            update: (values: Record<string, unknown>) => {
              const rec = { table, values, filters: [] as Array<[string, unknown]> }
              h.updates.push(rec)
              return {
                eq: async (col: string, v: unknown) => {
                  rec.filters.push([col, v])
                  return { error: h.updateError }
                },
              }
            },
          }),
        },
        accountId: 'acct-1',
        userId: 'user-1',
      }
    }),
  }
})

vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: vi.fn() }))

vi.mock('@/lib/whatsapp/meta-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp/meta-api')>()
  return { ...actual, registerPhoneNumber: vi.fn() }
})

import { POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { decrypt } from '@/lib/whatsapp/encryption'
import { MetaApiError, registerPhoneNumber } from '@/lib/whatsapp/meta-api'

const dec = vi.mocked(decrypt)
const register = vi.mocked(registerPhoneNumber)

function call(body: Record<string, unknown>) {
  return POST(
    new NextRequest('http://localhost/api/whatsapp/embedded-signup/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  __resetRateLimitForTests()
  vi.clearAllMocks()
  h.role = 'admin'
  h.row = { phone_number_id: '111222333', waba_id: '444555666', access_token: 'enc-token' }
  h.selectError = null
  h.updateError = null
  h.updates = []
  h.selectFilters = []
  dec.mockReturnValue('EAAB-plain-token')
  register.mockResolvedValue({ success: true } as never)
})

describe('POST /api/whatsapp/embedded-signup/pin', () => {
  it('registers with the saved row and marks the connection connected', async () => {
    const res = await call({ pin: '123456' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, registered: true })
    expect(h.selectFilters).toEqual([['account_id', 'acct-1']])
    expect(dec).toHaveBeenCalledWith('enc-token')
    expect(register).toHaveBeenCalledWith({
      phoneNumberId: '111222333',
      accessToken: 'EAAB-plain-token',
      pin: '123456',
    })
    expect(h.updates).toHaveLength(1)
    const u = h.updates[0]
    expect(u.table).toBe('whatsapp_config')
    expect(u.values.status).toBe('connected')
    expect(u.values.last_registration_error).toBeNull()
    expect(typeof u.values.registered_at).toBe('string')
    expect(u.values.connected_at).toBe(u.values.registered_at)
    expect(u.values.updated_at).toBe(u.values.registered_at)
    expect(u.filters).toEqual([['account_id', 'acct-1']])
  })

  it.each(['12a456', '12345', '1234567', '', undefined, 123456])('invalid PIN %j → 400', async (pin) => {
    const res = await call({ pin })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('PIN must be exactly 6 digits.')
    expect(register).not.toHaveBeenCalled()
    expect(h.updates).toHaveLength(0)
  })

  it('no saved config → 404', async () => {
    h.row = null
    const res = await call({ pin: '123456' })
    expect(res.status).toBe(404)
    expect((await res.json()).error).toContain('No WhatsApp configuration saved yet')
    expect(register).not.toHaveBeenCalled()
  })

  it('Meta 133005 → 400 with meta.step register and the row untouched', async () => {
    register.mockRejectedValue(
      new MetaApiError('Two step verification PIN Mismatch', {
        code: 133005,
        httpStatus: 400,
        fbtraceId: 'trace-9',
      }),
    )
    const res = await call({ pin: '123456' })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(typeof body.error).toBe('string')
    expect(body.meta.step).toBe('register')
    expect(body.meta.fbtrace_id).toBe('trace-9')
    expect(h.updates).toHaveLength(0)
  })

  it('corrupted token (decrypt throws) → shaped 500, no Meta call, no update', async () => {
    dec.mockImplementation(() => {
      throw new Error('bad decrypt')
    })
    const res = await call({ pin: '123456' })
    expect(res.status).toBe(500)
    expect((await res.json()).error).toContain('cannot be decrypted')
    expect(register).not.toHaveBeenCalled()
    expect(h.updates).toHaveLength(0)
  })

  it('select error → 500', async () => {
    h.selectError = { message: 'db down' }
    const res = await call({ pin: '123456' })
    expect(res.status).toBe(500)
    expect(register).not.toHaveBeenCalled()
  })

  it('update error after Meta success → 500', async () => {
    h.updateError = { message: 'db down' }
    const res = await call({ pin: '123456' })
    expect(res.status).toBe(500)
  })

  it('agent role → 403', async () => {
    h.role = 'agent'
    const res = await call({ pin: '123456' })
    expect(res.status).toBe(403)
    expect(register).not.toHaveBeenCalled()
  })
})
