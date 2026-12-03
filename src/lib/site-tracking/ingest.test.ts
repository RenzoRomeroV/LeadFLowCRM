import { beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetIngestForTests, buildIngestArgs, getTrackingAccountId, ingestSiteEvents } from './ingest'
import type { SiteEvent, SitePayload } from './payload'

const NOW = new Date('2026-11-30T15:00:00Z')
const T = NOW.getTime()
const VID = '6f1c2a4e-8b3d-4c5e-9f60-7a8b9c0d1e2f'
const SID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'
const CHROME_WIN =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function ev(partial: Partial<SiteEvent>): SiteEvent {
  return {
    type: 'page_view',
    ts: T,
    path: null,
    title: null,
    linkText: null,
    linkSection: null,
    linkUrl: null,
    linkType: null,
    activeMs: 0,
    ...partial,
  }
}

function payload(overrides: Partial<SitePayload> = {}): SitePayload {
  return {
    visitorId: VID,
    sessionId: SID,
    clientIp: '181.65.1.200',
    referrer: 'https://www.google.com/',
    utm: { source: null, medium: null, campaign: null },
    events: [
      ev({ type: 'page_view', ts: T - 30_000, path: '/', title: 'Inicio' }),
      ev({
        type: 'click',
        ts: T - 10_000,
        path: '/',
        linkText: 'Ver servicio',
        linkSection: 'Servicios',
        linkUrl: 'https://ainative.solmitsac.net/',
        linkType: 'subpagina',
      }),
      ev({ type: 'heartbeat', ts: T - 5_000, activeMs: 15_000 }),
    ],
    ...overrides,
  }
}

const base = {
  accountId: 'acct-1',
  serverIp: '192.168.0.14',
  userAgent: CHROME_WIN,
  originHost: 'solmitsac.net',
  now: NOW,
}

beforeEach(() => {
  __resetIngestForTests()
})

describe('buildIngestArgs', () => {
  it('maps a batch to the site_track_ingest arguments', () => {
    const args = buildIngestArgs({ ...base, payload: payload() })
    expect(args).toEqual({
      p_account_id: 'acct-1',
      p_visitor_id: VID,
      p_session_id: SID,
      p_first_ts: new Date(T - 30_000).toISOString(),
      p_last_ts: new Date(T - 5_000).toISOString(),
      p_pages: 1,
      p_clicks: 1,
      p_chat: false,
      p_active_s: 15,
      p_meta: {
        ip: '181.65.1.200',
        ip_source: 'client',
        device: 'desktop',
        browser: 'Chrome',
        os: 'Windows',
        referrer: 'https://www.google.com/',
        utm_source: null,
        utm_medium: null,
        utm_campaign: null,
        landing_path: '/',
      },
      p_events: [
        {
          ts: new Date(T - 30_000).toISOString(),
          type: 'page_view',
          path: '/',
          title: 'Inicio',
          link_text: null,
          link_section: null,
          link_url: null,
          link_type: null,
        },
        {
          ts: new Date(T - 10_000).toISOString(),
          type: 'click',
          path: '/',
          title: null,
          link_text: 'Ver servicio',
          link_section: 'Servicios',
          link_url: 'https://ainative.solmitsac.net/',
          link_type: 'subpagina',
        },
      ],
    })
  })

  it('prefers a public server IP over client_ip', () => {
    const args = buildIngestArgs({ ...base, serverIp: '190.236.10.4', payload: payload() })
    expect(args?.p_meta).toMatchObject({ ip: '190.236.10.4', ip_source: 'server' })
  })

  it('stores no IP when none is public', () => {
    const args = buildIngestArgs({ ...base, payload: payload({ clientIp: '10.1.1.1' }) })
    expect(args?.p_meta).toMatchObject({ ip: null, ip_source: null })
  })

  it('drops a referrer from the site itself (www or not)', () => {
    for (const referrer of ['https://solmitsac.net/nosotros.html', 'https://www.solmitsac.net/']) {
      const args = buildIngestArgs({ ...base, payload: payload({ referrer }) })
      expect(args?.p_meta.referrer).toBeNull()
    }
    const www = buildIngestArgs({ ...base, originHost: 'www.solmitsac.net', payload: payload({ referrer: 'https://solmitsac.net/' }) })
    expect(www?.p_meta.referrer).toBeNull()
  })

  it('carries utm values', () => {
    const args = buildIngestArgs({
      ...base,
      payload: payload({ utm: { source: 'facebook', medium: 'cpc', campaign: 'navidad' } }),
    })
    expect(args?.p_meta).toMatchObject({ utm_source: 'facebook', utm_medium: 'cpc', utm_campaign: 'navidad' })
  })

  it('returns null for a batch with no events', () => {
    expect(buildIngestArgs({ ...base, payload: payload({ events: [] }) })).toBeNull()
  })
})

function rpcDb(result: { data: unknown; error: unknown }) {
  const rpc = vi.fn(async () => result)
  return { db: { rpc } as never, rpc }
}

describe('ingestSiteEvents', () => {
  it('calls site_track_ingest and reports what the database said', async () => {
    const { db, rpc } = rpcDb({ data: { ok: true, new_session: true, ip: '181.65.1.200', needs_geo: true }, error: null })
    const res = await ingestSiteEvents(db, { ...base, payload: payload() })
    expect(rpc).toHaveBeenCalledWith('site_track_ingest', expect.objectContaining({ p_session_id: SID }))
    expect(res).toEqual({ stored: true, newSession: true, needsGeo: true, ip: '181.65.1.200' })
  })

  it('skips crawlers without touching the database', async () => {
    const { db, rpc } = rpcDb({ data: null, error: null })
    const res = await ingestSiteEvents(db, {
      ...base,
      userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      payload: payload(),
    })
    expect(res).toEqual({ stored: false, reason: 'bot' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('skips an empty batch', async () => {
    const { db, rpc } = rpcDb({ data: null, error: null })
    expect(await ingestSiteEvents(db, { ...base, payload: payload({ events: [] }) })).toEqual({
      stored: false,
      reason: 'empty',
    })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('reports a session owned by another visitor as a conflict', async () => {
    const { db } = rpcDb({ data: { ok: false }, error: null })
    expect(await ingestSiteEvents(db, { ...base, payload: payload() })).toEqual({ stored: false, reason: 'conflict' })
  })

  it('throws on a database error (the route answers 503)', async () => {
    const { db } = rpcDb({ data: null, error: { message: 'down' } })
    await expect(ingestSiteEvents(db, { ...base, payload: payload() })).rejects.toThrow()
  })
})

describe('getTrackingAccountId', () => {
  function accountDb(row: { id: string } | null, error: unknown = null) {
    const maybeSingle = vi.fn(async () => ({ data: row, error }))
    const chain = { select: () => chain, not: () => chain, order: () => chain, limit: () => chain, maybeSingle }
    return { db: { from: () => chain } as never, maybeSingle }
  }

  it('caches the Leads Web account for a few minutes', async () => {
    const { db, maybeSingle } = accountDb({ id: 'acct-1' })
    expect(await getTrackingAccountId(db, NOW)).toBe('acct-1')
    expect(await getTrackingAccountId(db, new Date(T + 60_000))).toBe('acct-1')
    expect(maybeSingle).toHaveBeenCalledTimes(1)
    expect(await getTrackingAccountId(db, new Date(T + 10 * 60_000))).toBe('acct-1')
    expect(maybeSingle).toHaveBeenCalledTimes(2)
  })

  it('returns null when no account is configured and does not cache it', async () => {
    const { db, maybeSingle } = accountDb(null)
    expect(await getTrackingAccountId(db, NOW)).toBeNull()
    expect(await getTrackingAccountId(db, NOW)).toBeNull()
    expect(maybeSingle).toHaveBeenCalledTimes(2)
  })

  it('throws on a lookup error', async () => {
    const { db } = accountDb(null, { message: 'down' })
    await expect(getTrackingAccountId(db, NOW)).rejects.toThrow()
  })
})
