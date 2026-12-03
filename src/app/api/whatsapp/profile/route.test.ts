import { beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'
let storedConfig: { phone_number_id: string; access_token: string } | null = null

function makeSupabaseMock() {
  function builder(table: string) {
    const result = () => {
      if (table === 'profiles') {
        return { data: { account_id: 'acct-1', account_role: callerRole }, error: null }
      }
      if (table === 'accounts') return { data: { id: 'acct-1', name: 'Acme' }, error: null }
      if (table === 'whatsapp_config') return { data: storedConfig, error: null }
      return { data: null, error: null }
    }
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq']) b[m] = vi.fn(() => b)
    b.single = vi.fn(async () => result())
    b.maybeSingle = vi.fn(async () => result())
    return b
  }
  return {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })),
    },
    from: vi.fn((table: string) => builder(table)),
  }
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => makeSupabaseMock()),
}))
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: vi.fn(() => 'plaintext-token'),
}))

const fetchMock = vi.fn()

import { GET, PUT } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status })
}

function put(body: unknown) {
  return PUT(
    new Request('http://localhost/api/whatsapp/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  callerRole = 'admin'
  storedConfig = { phone_number_id: '111', access_token: 'enc' }
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  __resetRateLimitForTests()
})

describe('GET /api/whatsapp/profile', () => {
  it('rejects non-admins with 403 and never calls Meta', async () => {
    callerRole = 'agent'
    const res = await GET()
    expect(res.status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns connected:false when there is no whatsapp_config', async () => {
    storedConfig = null
    const res = await GET()
    expect(await res.json()).toEqual({ connected: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns profile and verified name, token only in the header', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ data: [{ about: 'Hola' }] }))
      .mockResolvedValueOnce(
        jsonRes({ verified_name: 'Acme', display_phone_number: '+1 555' }),
      )
    const res = await GET()
    const json = await res.json()
    expect(json).toEqual({
      connected: true,
      profile: { about: 'Hola' },
      verifiedName: 'Acme',
      displayPhoneNumber: '+1 555',
    })
    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url)).not.toContain('plaintext-token')
      expect((init as RequestInit).headers).toMatchObject({
        Authorization: 'Bearer plaintext-token',
      })
    }
    expect(JSON.stringify(json)).not.toContain('plaintext-token')
  })
})

describe('PUT /api/whatsapp/profile', () => {
  it('rejects non-admins with 403', async () => {
    callerRole = 'agent'
    const res = await put({ about: 'x' })
    expect(res.status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('answers 400 not_connected without a config', async () => {
    storedConfig = null
    const res = await put({ about: 'x' })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('not_connected')
  })

  it('rejects invalid input before touching Meta', async () => {
    const res = await put({ about: 'x'.repeat(140) })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('about_too_long')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('omits empty strings, keeps websites: [], and re-reads the profile', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonRes({ success: true }))
      .mockResolvedValueOnce(jsonRes({ data: [{ about: 'Hi', websites: [] }] }))
    const res = await put({ about: 'Hi', description: '', email: '', websites: [] })
    expect(res.status).toBe(200)
    expect((await res.json()).profile).toEqual({ about: 'Hi', websites: [] })
    const [, init] = fetchMock.mock.calls[0]
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      messaging_product: 'whatsapp',
      about: 'Hi',
      websites: [],
    })
  })

  it('maps Meta token errors to a code without leaking the token', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonRes({ error: { message: 'Invalid OAuth plaintext-token', code: 190 } }, 401),
    )
    const res = await put({ about: 'Hi' })
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json).toEqual({ error: 'meta_token' })
  })
})
