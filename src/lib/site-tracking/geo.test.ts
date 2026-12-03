import { beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetGeoForTests, applySessionGeo, lookupGeo, parseIpinfo } from './geo'

const NOW = new Date('2026-11-30T15:00:00Z')

interface GeoRow {
  ip: string
  city: string | null
  region: string | null
  country: string | null
  looked_up_at: string
}

function fakeDb(opts: { cached?: GeoRow | null; selectError?: boolean } = {}) {
  const calls = {
    upserts: [] as Record<string, unknown>[],
    sessionUpdates: [] as { payload: Record<string, unknown>; filters: unknown[][] }[],
  }
  const db = {
    from(table: string) {
      if (table === 'site_ip_geo') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () =>
            opts.selectError
              ? { data: null, error: { message: 'boom' } }
              : { data: opts.cached ?? null, error: null },
          upsert: async (payload: Record<string, unknown>) => {
            calls.upserts.push(payload)
            return { error: null }
          },
        }
        return chain
      }
      if (table === 'site_sessions') {
        const entry = { payload: {} as Record<string, unknown>, filters: [] as unknown[][] }
        const chain = {
          update: (payload: Record<string, unknown>) => {
            entry.payload = payload
            calls.sessionUpdates.push(entry)
            return chain
          },
          eq: (...args: unknown[]) => {
            entry.filters.push(['eq', ...args])
            return chain
          },
          is: (...args: unknown[]) => {
            entry.filters.push(['is', ...args])
            return Promise.resolve({ error: null })
          },
        }
        return chain
      }
      throw new Error(`unexpected table ${table}`)
    },
  }
  return { db: db as never, calls }
}

function okFetch(body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
}

beforeEach(() => {
  __resetGeoForTests()
})

describe('parseIpinfo', () => {
  it('keeps city/region/country and caps them', () => {
    expect(parseIpinfo({ ip: '1.1.1.1', city: 'Lima', region: 'Lima', country: 'PE', loc: '-12,-77' })).toEqual({
      city: 'Lima',
      region: 'Lima',
      country: 'PE',
    })
    expect(parseIpinfo({ city: 'x'.repeat(500) }).city).toHaveLength(100)
  })

  it('returns empty geo for bogons and junk', () => {
    expect(parseIpinfo({ ip: '10.0.0.1', bogon: true })).toEqual({ city: null, region: null, country: null })
    expect(parseIpinfo(null)).toEqual({ city: null, region: null, country: null })
    expect(parseIpinfo({ city: 5 })).toEqual({ city: null, region: null, country: null })
  })
})

describe('lookupGeo', () => {
  it('uses a fresh cache row without calling ipinfo', async () => {
    const { db } = fakeDb({
      cached: { ip: '8.8.8.8', city: 'Lima', region: 'Lima', country: 'PE', looked_up_at: '2026-11-20T00:00:00Z' },
    })
    const fetchImpl = vi.fn()
    const geo = await lookupGeo(db, '8.8.8.8', { fetchImpl, now: NOW })
    expect(geo).toEqual({ city: 'Lima', region: 'Lima', country: 'PE' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('refreshes a cache row older than 30 days and stores the result', async () => {
    const { db, calls } = fakeDb({
      cached: { ip: '8.8.8.8', city: 'Old', region: null, country: 'PE', looked_up_at: '2026-10-01T00:00:00Z' },
    })
    const fetchImpl = okFetch({ city: 'Arequipa', region: 'Arequipa', country: 'PE' })
    const geo = await lookupGeo(db, '8.8.8.8', { fetchImpl, now: NOW })
    expect(geo).toEqual({ city: 'Arequipa', region: 'Arequipa', country: 'PE' })
    expect(calls.upserts).toEqual([
      { ip: '8.8.8.8', city: 'Arequipa', region: 'Arequipa', country: 'PE', looked_up_at: NOW.toISOString() },
    ])
  })

  it('calls ipinfo with the token as a bearer header when configured', async () => {
    const { db } = fakeDb()
    const fetchImpl = okFetch({ city: 'Lima', region: 'Lima', country: 'PE' })
    await lookupGeo(db, '2800:200:e840::1', { fetchImpl, token: 'tok', now: NOW })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://ipinfo.io/2800%3A200%3Ae840%3A%3A1/json')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('works without a token', async () => {
    const { db } = fakeDb()
    const fetchImpl = okFetch({ city: 'Lima', country: 'PE' })
    await lookupGeo(db, '8.8.8.8', { fetchImpl, token: undefined, now: NOW })
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined()
  })

  it('never throws: network errors, HTTP errors and bad JSON give null', async () => {
    const { db } = fakeDb()
    expect(await lookupGeo(db, '8.8.8.8', { fetchImpl: vi.fn(async () => Promise.reject(new Error('x'))), now: NOW })).toBeNull()
    __resetGeoForTests()
    expect(
      await lookupGeo(db, '8.8.8.8', { fetchImpl: vi.fn(async () => new Response('no', { status: 429 })), now: NOW }),
    ).toBeNull()
    __resetGeoForTests()
    expect(
      await lookupGeo(db, '8.8.8.8', { fetchImpl: vi.fn(async () => new Response('{bad', { status: 200 })), now: NOW }),
    ).toBeNull()
  })

  it('backs off an IP for a while after a failed lookup', async () => {
    const { db } = fakeDb()
    const failing = vi.fn(async () => Promise.reject(new Error('timeout')))
    await lookupGeo(db, '8.8.8.8', { fetchImpl: failing, now: NOW })
    const second = vi.fn()
    expect(await lookupGeo(db, '8.8.8.8', { fetchImpl: second, now: new Date(NOW.getTime() + 60_000) })).toBeNull()
    expect(second).not.toHaveBeenCalled()
  })

  it('still looks up when the cache read fails', async () => {
    const { db } = fakeDb({ selectError: true })
    const fetchImpl = okFetch({ city: 'Lima', country: 'PE' })
    expect(await lookupGeo(db, '8.8.8.8', { fetchImpl, now: NOW })).toMatchObject({ city: 'Lima' })
  })

  it('refuses to look up a non-public IP', async () => {
    const { db } = fakeDb()
    const fetchImpl = vi.fn()
    expect(await lookupGeo(db, '192.168.0.14', { fetchImpl, now: NOW })).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('applySessionGeo', () => {
  it('writes the place on the session only while it has none', async () => {
    const { db, calls } = fakeDb()
    await applySessionGeo(db, 'sess-1', '8.8.8.8', { fetchImpl: okFetch({ city: 'Lima', region: 'Lima', country: 'PE' }), now: NOW })
    expect(calls.sessionUpdates).toEqual([
      {
        payload: { city: 'Lima', region: 'Lima', country: 'PE' },
        filters: [
          ['eq', 'id', 'sess-1'],
          ['is', 'city', null],
        ],
      },
    ])
  })

  it('does nothing when the lookup found no place', async () => {
    const { db, calls } = fakeDb()
    await applySessionGeo(db, 'sess-1', '8.8.8.8', { fetchImpl: okFetch({ bogon: true }), now: NOW })
    expect(calls.sessionUpdates).toEqual([])
  })

  it('never throws', async () => {
    const db = {
      from() {
        throw new Error('db down')
      },
    } as never
    await expect(applySessionGeo(db, 'sess-1', '8.8.8.8', { fetchImpl: vi.fn(), now: NOW })).resolves.toBeUndefined()
  })
})
