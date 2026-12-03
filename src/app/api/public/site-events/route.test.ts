import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  afterCallbacks: [] as (() => Promise<void> | void)[],
  rpcCalls: [] as { fn: string; args: Record<string, unknown> }[],
  rpcResult: { data: { ok: true, new_session: true, ip: '181.65.1.200', needs_geo: true }, error: null } as {
    data: unknown
    error: unknown
  },
  account: { id: 'acct-1', owner_user_id: 'owner-1' } as { id: string; owner_user_id: string } | null,
  geoCalls: [] as unknown[][],
}))

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>()
  return {
    ...actual,
    after: (cb: () => Promise<void> | void) => {
      h.afterCallbacks.push(cb)
    },
  }
})

vi.mock('@/lib/site-tracking/admin-client', () => {
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      h.rpcCalls.push({ fn, args })
      return h.rpcResult
    },
    from: (table: string) => {
      if (table !== 'accounts') throw new Error(`unexpected table ${table}`)
      const chain = {
        select: () => chain,
        not: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => ({ data: h.account, error: null }),
      }
      return chain
    },
  }
  return { siteTrackingAdmin: () => db }
})

vi.mock('@/lib/site-tracking/geo', () => ({
  applySessionGeo: vi.fn(async (...args: unknown[]) => {
    h.geoCalls.push(args)
  }),
}))

import { OPTIONS, POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { __resetIngestForTests } from '@/lib/site-tracking/ingest'

const ORIGIN = 'https://solmitsac.net'
const ORIGINAL_CORS = process.env.LEADS_WEB_CORS_ORIGINS
const VID = '6f1c2a4e-8b3d-4c5e-9f60-7a8b9c0d1e2f'
const SID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'
const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    v: 1,
    visitor_id: VID,
    session_id: SID,
    client_ip: '181.65.1.200',
    referrer: 'https://www.google.com/',
    utm: { source: '', medium: '', campaign: '' },
    screen: '1366x768',
    lang: 'es-PE',
    events: [{ type: 'page_view', ts: Date.now() - 1000, path: '/', title: 'Inicio' }],
    ...overrides,
  }
}

function post(
  body: unknown,
  opts: { origin?: string | null; contentType?: string; ip?: string; ua?: string; raw?: string } = {},
) {
  const headers: Record<string, string> = {
    'content-type': opts.contentType ?? 'text/plain;charset=UTF-8',
    'x-real-ip': opts.ip ?? '192.168.0.14',
    'user-agent': opts.ua ?? CHROME,
  }
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN
  return new Request('https://x.test/api/public/site-events', {
    method: 'POST',
    headers,
    body: opts.raw ?? JSON.stringify(body),
  })
}

beforeEach(() => {
  process.env.LEADS_WEB_CORS_ORIGINS = `${ORIGIN},https://www.solmitsac.net`
  __resetRateLimitForTests()
  __resetIngestForTests()
  h.afterCallbacks = []
  h.rpcCalls = []
  h.geoCalls = []
  h.account = { id: 'acct-1', owner_user_id: 'owner-1' }
  h.rpcResult = { data: { ok: true, new_session: true, ip: '181.65.1.200', needs_geo: true }, error: null }
})

afterEach(() => {
  if (ORIGINAL_CORS === undefined) delete process.env.LEADS_WEB_CORS_ORIGINS
  else process.env.LEADS_WEB_CORS_ORIGINS = ORIGINAL_CORS
})

describe('POST /api/public/site-events', () => {
  it('stores a text/plain beacon and answers 204 with CORS headers', async () => {
    const res = await POST(post(validBody()))
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(h.rpcCalls).toHaveLength(1)
    expect(h.rpcCalls[0].fn).toBe('site_track_ingest')
    expect(h.rpcCalls[0].args).toMatchObject({
      p_account_id: 'acct-1',
      p_visitor_id: VID,
      p_session_id: SID,
      p_pages: 1,
      p_meta: { ip: '181.65.1.200', ip_source: 'client', browser: 'Chrome', os: 'Windows', device: 'desktop' },
    })
  })

  it('accepts an application/json body too', async () => {
    const res = await POST(post(validBody(), { contentType: 'application/json' }))
    expect(res.status).toBe(204)
    expect(h.rpcCalls).toHaveLength(1)
  })

  it('runs the geo lookup after the response, only when the session needs it', async () => {
    await POST(post(validBody()))
    expect(h.geoCalls).toHaveLength(0)
    expect(h.afterCallbacks).toHaveLength(1)
    for (const cb of h.afterCallbacks) await cb()
    expect(h.geoCalls[0].slice(1)).toEqual([SID, '181.65.1.200'])

    h.afterCallbacks = []
    h.rpcResult = { data: { ok: true, new_session: false, ip: '181.65.1.200', needs_geo: false }, error: null }
    await POST(post(validBody()))
    expect(h.afterCallbacks).toHaveLength(0)
  })

  it('rejects a request without Origin (browsers only)', async () => {
    const res = await POST(post(validBody(), { origin: null }))
    expect(res.status).toBe(403)
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('rejects an unknown Origin without echoing CORS headers', async () => {
    const res = await POST(post(validBody(), { origin: 'https://evil.example.com' }))
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('answers 400 (never 500) for bad payloads, without internals', async () => {
    for (const raw of ['not json', '[]', JSON.stringify(validBody({ v: 9 })), JSON.stringify(validBody({ visitor_id: 'x' }))]) {
      const res = await POST(post(null, { raw }))
      expect(res.status).toBe(400)
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
      const body = (await res.json()) as { error: string }
      expect(Object.keys(body)).toEqual(['error'])
    }
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('answers 413 for a body over 32 KB', async () => {
    const res = await POST(post(validBody({ referrer: `https://a.com/${'x'.repeat(40_000)}` })))
    expect(res.status).toBe(413)
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('answers 204 without storing an empty batch or a crawler', async () => {
    expect((await POST(post(validBody({ events: [] })))).status).toBe(204)
    expect((await POST(post(validBody({ events: [{ type: 'form_submit', ts: Date.now() }] })))).status).toBe(204)
    const bot = await POST(post(validBody(), { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }))
    expect(bot.status).toBe(204)
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('answers 204 and drops the batch when no Leads Web account exists', async () => {
    h.account = null
    expect((await POST(post(validBody()))).status).toBe(204)
    expect(h.rpcCalls).toHaveLength(0)
  })

  it('answers a generic 503 when the database fails', async () => {
    h.rpcResult = { data: null, error: { message: 'relation "site_sessions" does not exist' } }
    const res = await POST(post(validBody()))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'unavailable' })
  })

  it('rate-limits per visitor_id', async () => {
    let last = 0
    for (let i = 0; i < 121; i++) last = (await POST(post(validBody()))).status
    expect(last).toBe(429)
    const other = await POST(post(validBody({ visitor_id: '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d' })))
    expect(other.status).toBe(204)
  })

  it('rate-limits per server-seen IP as a flood backstop', async () => {
    let last = 0
    for (let i = 0; i < 1201; i++) {
      const vid = `0b1c2d3e-4f50-4a6b-8c7d-${String(i).padStart(12, '0')}`
      last = (await POST(post(validBody({ visitor_id: vid, events: [] }), { ip: '8.8.4.4' }))).status
    }
    expect(last).toBe(429)
  })
})

describe('OPTIONS /api/public/site-events', () => {
  it('answers the preflight for an allowed origin', async () => {
    const res = await OPTIONS(new Request('https://x.test/api/public/site-events', { method: 'OPTIONS', headers: { origin: ORIGIN } }))
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST')
  })

  it('refuses a missing or unknown origin', async () => {
    expect((await OPTIONS(new Request('https://x.test/api/public/site-events', { method: 'OPTIONS' }))).status).toBe(403)
    expect(
      (
        await OPTIONS(
          new Request('https://x.test/api/public/site-events', { method: 'OPTIONS', headers: { origin: 'https://evil.example.com' } }),
        )
      ).status,
    ).toBe(403)
  })
})
