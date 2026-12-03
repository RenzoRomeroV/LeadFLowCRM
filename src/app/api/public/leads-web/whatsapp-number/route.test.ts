import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  account: { id: 'acct-1' } as { id: string } | null,
  config: { display_phone_number: '+1 555 0100', status: 'connected' } as {
    display_phone_number: string | null
    status: string
  } | null,
}))

function fakeDb() {
  return {
    from(table: string) {
      if (table === 'accounts') {
        const chain: Record<string, unknown> = {
          select: () => chain,
          not: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => Promise.resolve({ data: h.account, error: null }),
        }
        return chain
      }
      if (table === 'whatsapp_config') {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: () => Promise.resolve({ data: h.config, error: null }),
        }
        return chain
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

vi.mock('../admin-client', () => ({ supabaseAdmin: () => fakeDb() }))

import { GET } from './route'

const ALLOWED_ORIGIN = 'https://koda.solmitservices.net'
const ORIGINAL_CORS = process.env.LEADS_WEB_CORS_ORIGINS

function getRequest(origin: string | null) {
  return new Request('https://x.test/api/public/leads-web/whatsapp-number', {
    headers: origin ? { origin } : {},
  })
}

beforeEach(() => {
  process.env.LEADS_WEB_CORS_ORIGINS = ALLOWED_ORIGIN
  h.account = { id: 'acct-1' }
  h.config = { display_phone_number: '+1 555 0100', status: 'connected' }
})

afterEach(() => {
  if (ORIGINAL_CORS === undefined) delete process.env.LEADS_WEB_CORS_ORIGINS
  else process.env.LEADS_WEB_CORS_ORIGINS = ORIGINAL_CORS
})

describe('GET /api/public/leads-web/whatsapp-number', () => {
  it("returns the account's cached number as whatsapp_number for an allowed origin", async () => {
    const res = await GET(getRequest(ALLOWED_ORIGIN))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ whatsapp_number: '+15550100' })
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ALLOWED_ORIGIN)
  })

  it('answers a request with no Origin (server-side caller) without CORS headers', async () => {
    const res = await GET(getRequest(null))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ whatsapp_number: '+15550100' })
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('returns null when no whatsapp_config row exists yet', async () => {
    h.config = null
    const res = await GET(getRequest(ALLOWED_ORIGIN))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ whatsapp_number: null })
  })

  it('returns null when the config exists but is not connected (stale cached number)', async () => {
    h.config = { display_phone_number: '+1 555 0100', status: 'disconnected' }
    const res = await GET(getRequest(ALLOWED_ORIGIN))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ whatsapp_number: null })
  })

  it('rejects a disallowed origin with no CORS headers', async () => {
    const res = await GET(getRequest('https://evil.example.com'))
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})
