import { describe, expect, it } from 'vitest'

import {
  MAX_BODY_BYTES,
  MAX_EVENTS,
  isUuid,
  normalizeEventTimes,
  parseSitePayload,
  summarizeBatch,
  type SiteEvent,
} from './payload'

const NOW = Date.UTC(2026, 10, 30, 15, 0, 0)
const VID = '6f1c2a4e-8b3d-4c5e-9f60-7a8b9c0d1e2f'
const SID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'

function body(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    v: 1,
    visitor_id: VID,
    session_id: SID,
    client_ip: '181.65.1.200',
    referrer: 'https://www.google.com/search?q=solmit',
    utm: { source: 'facebook', medium: 'cpc', campaign: 'navidad' },
    screen: '1366x768',
    lang: 'es-PE',
    events: [{ type: 'page_view', ts: NOW - 1000, path: '/nosotros.html', title: 'Nosotros' }],
    ...overrides,
  })
}

describe('isUuid', () => {
  it('accepts canonical uuids in any case and rejects the rest', () => {
    expect(isUuid(VID)).toBe(true)
    expect(isUuid(VID.toUpperCase())).toBe(true)
    expect(isUuid('not-a-uuid')).toBe(false)
    expect(isUuid(`${VID}x`)).toBe(false)
    expect(isUuid(null)).toBe(false)
    expect(isUuid(123)).toBe(false)
  })
})

describe('parseSitePayload', () => {
  it('parses a valid body and sanitises it', () => {
    const res = parseSitePayload(body(), NOW)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.payload.visitorId).toBe(VID)
    expect(res.payload.sessionId).toBe(SID)
    expect(res.payload.clientIp).toBe('181.65.1.200')
    expect(res.payload.referrer).toBe('https://www.google.com/search')
    expect(res.payload.utm).toEqual({ source: 'facebook', medium: 'cpc', campaign: 'navidad' })
    expect(res.payload.events).toEqual([
      {
        type: 'page_view',
        ts: NOW - 1000,
        path: '/nosotros.html',
        title: 'Nosotros',
        linkText: null,
        linkSection: null,
        linkUrl: null,
        linkType: null,
        activeMs: 0,
      },
    ])
  })

  it('lowercases the ids', () => {
    const res = parseSitePayload(body({ visitor_id: VID.toUpperCase() }), NOW)
    expect(res.ok && res.payload.visitorId).toBe(VID)
  })

  it('rejects a body over 32 KB', () => {
    const big = body({ events: [{ type: 'page_view', ts: NOW, title: 'x'.repeat(MAX_BODY_BYTES) }] })
    expect(parseSitePayload(big, NOW)).toEqual({ ok: false, error: 'too_large' })
  })

  it('counts bytes, not characters', () => {
    const almost = 'ñ'.repeat(MAX_BODY_BYTES / 2)
    expect(parseSitePayload(body({ referrer: almost }), NOW)).toEqual({ ok: false, error: 'too_large' })
  })

  it('rejects non-JSON and non-object bodies', () => {
    expect(parseSitePayload('nope', NOW)).toEqual({ ok: false, error: 'invalid_json' })
    expect(parseSitePayload('[1,2]', NOW)).toEqual({ ok: false, error: 'invalid_body' })
    expect(parseSitePayload('null', NOW)).toEqual({ ok: false, error: 'invalid_body' })
  })

  it('rejects an unknown version', () => {
    expect(parseSitePayload(body({ v: 2 }), NOW)).toEqual({ ok: false, error: 'invalid_version' })
    expect(parseSitePayload(body({ v: undefined }), NOW)).toEqual({ ok: false, error: 'invalid_version' })
  })

  it('rejects missing or malformed ids', () => {
    expect(parseSitePayload(body({ visitor_id: 'abc' }), NOW)).toEqual({ ok: false, error: 'invalid_ids' })
    expect(parseSitePayload(body({ session_id: undefined }), NOW)).toEqual({ ok: false, error: 'invalid_ids' })
  })

  it('rejects a non-array events field', () => {
    expect(parseSitePayload(body({ events: 'x' }), NOW)).toEqual({ ok: false, error: 'invalid_events' })
  })

  it('keeps at most 50 events', () => {
    const events = Array.from({ length: 60 }, (_, i) => ({ type: 'click', ts: NOW - 60_000 + i }))
    const res = parseSitePayload(body({ events }), NOW)
    expect(res.ok && res.payload.events).toHaveLength(MAX_EVENTS)
  })

  it('drops unknown event types and timestamps outside ±1 day', () => {
    const events = [
      { type: 'page_view', ts: NOW },
      { type: 'form_submit', ts: NOW },
      { type: 'click', ts: NOW - 2 * 86_400_000 },
      { type: 'click', ts: NOW + 2 * 86_400_000 },
      { type: 'click', ts: 'yesterday' },
      { type: 'click' },
      'garbage',
      null,
    ]
    const res = parseSitePayload(body({ events }), NOW)
    expect(res.ok && res.payload.events.map((e) => e.type)).toEqual(['page_view'])
  })

  it('caps string lengths, strips control characters and query strings from paths', () => {
    const events = [
      {
        type: 'click',
        ts: NOW,
        path: '/index.html?utm_source=x#top',
        link_text: `  Ver\u0000 servicio\n${'a'.repeat(400)}`,
        link_section: 's'.repeat(500),
        link_url: `https://solmitsac.net/${'u'.repeat(900)}`,
        link_type: 'whatsapp',
      },
    ]
    const res = parseSitePayload(body({ events }), NOW)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const e = res.payload.events[0]
    expect(e.path).toBe('/index.html')
    expect(e.linkText?.startsWith('Ver servicio a')).toBe(true)
    expect(e.linkText).toHaveLength(200)
    expect(e.linkSection).toHaveLength(200)
    expect(e.linkUrl).toHaveLength(500)
    expect(e.linkType).toBe('whatsapp')
  })

  it('nulls an unknown link_type and clamps active_ms', () => {
    const events = [
      { type: 'click', ts: NOW, link_type: 'nuclear' },
      { type: 'heartbeat', ts: NOW, active_ms: 15_000 },
      { type: 'heartbeat', ts: NOW, active_ms: 99_999_999 },
      { type: 'heartbeat', ts: NOW, active_ms: -5 },
    ]
    const res = parseSitePayload(body({ events }), NOW)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.payload.events[0].linkType).toBeNull()
    expect(res.payload.events.slice(1).map((e) => e.activeMs)).toEqual([15_000, 120_000, 0])
  })

  it('accepts every contract link_type', () => {
    for (const lt of ['subpagina', 'interno', 'externo', 'whatsapp', 'email', 'telefono', 'boton']) {
      const res = parseSitePayload(body({ events: [{ type: 'click', ts: NOW, link_type: lt }] }), NOW)
      expect(res.ok && res.payload.events[0].linkType).toBe(lt)
    }
  })

  it('tolerates missing optional fields', () => {
    const res = parseSitePayload(
      JSON.stringify({ v: 1, visitor_id: VID, session_id: SID, events: [{ type: 'leave', ts: NOW }] }),
      NOW,
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.payload.clientIp).toBeNull()
    expect(res.payload.referrer).toBeNull()
    expect(res.payload.utm).toEqual({ source: null, medium: null, campaign: null })
  })

  it('drops a referrer that is not an http(s) URL', () => {
    expect(parseSitePayload(body({ referrer: 'javascript:alert(1)' }), NOW)).toMatchObject({
      ok: true,
      payload: { referrer: null },
    })
    expect(parseSitePayload(body({ referrer: '' }), NOW)).toMatchObject({ ok: true, payload: { referrer: null } })
  })

  it('keeps an empty but valid events list (nothing to store)', () => {
    const res = parseSitePayload(body({ events: [] }), NOW)
    expect(res.ok && res.payload.events).toEqual([])
  })
})

function ev(partial: Partial<SiteEvent>): SiteEvent {
  return {
    type: 'page_view',
    ts: NOW,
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

describe('normalizeEventTimes', () => {
  it('leaves times alone when the client clock is close to the server', () => {
    const events = [ev({ ts: NOW - 20_000 }), ev({ ts: NOW - 5_000 })]
    expect(normalizeEventTimes(events, NOW).map((e) => e.ts)).toEqual([NOW - 20_000, NOW - 5_000])
  })

  it('shifts the whole batch when the client clock is off by more than 2 minutes', () => {
    const skew = 10 * 60_000
    const events = [ev({ ts: NOW - skew - 3_000 }), ev({ ts: NOW - skew })]
    expect(normalizeEventTimes(events, NOW).map((e) => e.ts)).toEqual([NOW - 3_000, NOW])
    const ahead = [ev({ ts: NOW + skew })]
    expect(normalizeEventTimes(ahead, NOW).map((e) => e.ts)).toEqual([NOW])
  })

  it('never leaves an event in the future', () => {
    const events = [ev({ ts: NOW + 60_000 })]
    expect(normalizeEventTimes(events, NOW)[0].ts).toBe(NOW)
  })

  it('returns events sorted by time', () => {
    const events = [ev({ ts: NOW - 1_000, type: 'click' }), ev({ ts: NOW - 9_000 })]
    expect(normalizeEventTimes(events, NOW).map((e) => e.type)).toEqual(['page_view', 'click'])
  })
})

describe('summarizeBatch', () => {
  it('counts pages, clicks, chat, active time and keeps heartbeats out of the stored events', () => {
    const events = [
      ev({ type: 'page_view', ts: NOW - 60_000, path: '/' }),
      ev({ type: 'click', ts: NOW - 50_000 }),
      ev({ type: 'heartbeat', ts: NOW - 45_000, activeMs: 15_000 }),
      ev({ type: 'chat_open', ts: NOW - 40_000 }),
      ev({ type: 'heartbeat', ts: NOW - 30_000, activeMs: 14_600 }),
      ev({ type: 'page_view', ts: NOW - 20_000, path: '/nosotros.html' }),
      ev({ type: 'click', ts: NOW - 10_000 }),
      ev({ type: 'leave', ts: NOW - 5_000, activeMs: 9_000 }),
    ]
    const s = summarizeBatch(events)
    expect(s.firstTs).toBe(NOW - 60_000)
    expect(s.lastTs).toBe(NOW - 5_000)
    expect(s.pages).toBe(2)
    expect(s.clicks).toBe(2)
    expect(s.chat).toBe(true)
    expect(s.activeS).toBe(30)
    expect(s.landingPath).toBe('/')
    expect(s.stored.map((e) => e.type)).toEqual(['page_view', 'click', 'chat_open', 'page_view', 'click', 'leave'])
  })

  it('handles a heartbeat-only batch', () => {
    const s = summarizeBatch([ev({ type: 'heartbeat', ts: NOW, activeMs: 15_000 })])
    expect(s).toMatchObject({ pages: 0, clicks: 0, chat: false, activeS: 15, landingPath: null, stored: [] })
  })
})
