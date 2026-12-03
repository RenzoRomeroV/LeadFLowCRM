import { describe, expect, it } from 'vitest'

import {
  classifyOrigin,
  isOnline,
  pickHotVisitors,
  shapeSession,
  shapeTimelineEvent,
  type SessionRow,
} from './present'

const NOW = new Date('2026-11-30T15:00:00Z')

describe('classifyOrigin', () => {
  it('direct when there is no referrer or utm', () => {
    expect(classifyOrigin({ referrer: null })).toEqual({ kind: 'direct', label: null })
  })

  it('a campaign wins over the referrer', () => {
    expect(
      classifyOrigin({ referrer: 'https://l.facebook.com/', utmSource: 'facebook', utmCampaign: 'navidad' }),
    ).toEqual({ kind: 'campaign', label: 'facebook · navidad' })
    expect(classifyOrigin({ referrer: null, utmCampaign: 'navidad' })).toEqual({ kind: 'campaign', label: 'navidad' })
  })

  it('recognises search engines', () => {
    expect(classifyOrigin({ referrer: 'https://www.google.com/' })).toEqual({ kind: 'search', label: 'Google' })
    expect(classifyOrigin({ referrer: 'https://www.google.com.pe/' })).toEqual({ kind: 'search', label: 'Google' })
    expect(classifyOrigin({ referrer: 'https://www.bing.com/search' })).toEqual({ kind: 'search', label: 'Bing' })
    expect(classifyOrigin({ referrer: 'https://duckduckgo.com/' })).toEqual({ kind: 'search', label: 'DuckDuckGo' })
    expect(classifyOrigin({ referrer: 'https://search.brave.com/' })).toEqual({ kind: 'search', label: 'Brave Search' })
  })

  it('recognises social networks', () => {
    expect(classifyOrigin({ referrer: 'https://l.facebook.com/' })).toEqual({ kind: 'social', label: 'Facebook' })
    expect(classifyOrigin({ referrer: 'https://www.instagram.com/' })).toEqual({ kind: 'social', label: 'Instagram' })
    expect(classifyOrigin({ referrer: 'https://www.linkedin.com/feed/' })).toEqual({ kind: 'social', label: 'LinkedIn' })
    expect(classifyOrigin({ referrer: 'https://t.co/abc' })).toEqual({ kind: 'social', label: 'X' })
    expect(classifyOrigin({ referrer: 'https://www.youtube.com/' })).toEqual({ kind: 'social', label: 'YouTube' })
  })

  it('anything else is a referral named by its host', () => {
    expect(classifyOrigin({ referrer: 'https://www.blog.example.com/post' })).toEqual({
      kind: 'referral',
      label: 'blog.example.com',
    })
  })

  it('treats an unparseable referrer as direct', () => {
    expect(classifyOrigin({ referrer: 'not a url' })).toEqual({ kind: 'direct', label: null })
  })
})

describe('isOnline', () => {
  it('is true within 2 minutes of the last activity', () => {
    expect(isOnline('2026-11-30T14:58:30Z', NOW)).toBe(true)
    expect(isOnline('2026-11-30T14:57:59Z', NOW)).toBe(false)
  })
})

const ROW: SessionRow = {
  id: 's1',
  visitor_id: 'v1',
  started_at: '2026-11-30T14:50:00Z',
  last_seen_at: '2026-11-30T14:59:00Z',
  duration_s: 540,
  active_s: 300,
  ip: '181.65.1.200',
  city: 'Lima',
  region: 'Lima',
  country: 'PE',
  device: 'mobile',
  browser: 'Chrome',
  os: 'Android',
  referrer: 'https://www.google.com/',
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  landing_path: '/',
  pages_count: 3,
  clicks_count: 2,
  chat_opened: true,
  lead_id: null,
}

describe('shapeSession', () => {
  it('maps a row with its visitor and lead', () => {
    const s = shapeSession(
      ROW,
      { id: 'v1', sessions_count: 3, lead_id: 'l1', name: 'Juana' },
      new Map([['l1', { id: 'l1', name: 'Juana Pérez', contact_id: 'c1' }]]),
      NOW,
    )
    expect(s).toEqual({
      id: 's1',
      visitorId: 'v1',
      startedAt: '2026-11-30T14:50:00Z',
      lastSeenAt: '2026-11-30T14:59:00Z',
      durationS: 540,
      activeS: 300,
      ip: '181.65.1.200',
      city: 'Lima',
      region: 'Lima',
      country: 'PE',
      device: 'mobile',
      browser: 'Chrome',
      os: 'Android',
      origin: { kind: 'search', label: 'Google' },
      landingPath: '/',
      pagesCount: 3,
      clicksCount: 2,
      chatOpened: true,
      online: true,
      visitorSessions: 3,
      lead: { id: 'l1', name: 'Juana Pérez', contactId: 'c1' },
    })
  })

  it('falls back to the visitor name and the session lead when the lead row is gone', () => {
    const s = shapeSession({ ...ROW, lead_id: 'l2' }, { id: 'v1', sessions_count: 1, lead_id: null, name: 'Ana' }, new Map(), NOW)
    expect(s.lead).toEqual({ id: 'l2', name: 'Ana', contactId: null })
  })

  it('has no lead and counts one session without a visitor row', () => {
    const s = shapeSession(ROW, undefined, new Map(), NOW)
    expect(s.lead).toBeNull()
    expect(s.visitorSessions).toBe(1)
  })
})

describe('pickHotVisitors', () => {
  const visitors = [
    { id: 'v1', sessions_count: 3, lead_id: null, last_seen_at: '2026-11-30T14:00:00Z' },
    { id: 'v2', sessions_count: 1, lead_id: null, last_seen_at: '2026-11-30T14:30:00Z' },
    { id: 'v3', sessions_count: 5, lead_id: 'l1', last_seen_at: '2026-11-30T14:40:00Z' },
    { id: 'v4', sessions_count: 1, lead_id: null, last_seen_at: '2026-11-30T14:50:00Z' },
  ]
  const sessions = [
    { id: 's4', visitor_id: 'v4', started_at: '2026-11-30T14:45:00Z', chat_opened: false, city: 'Cusco', country: 'PE', device: 'desktop', browser: 'Edge', os: 'Windows' },
    { id: 's2', visitor_id: 'v2', started_at: '2026-11-30T14:20:00Z', chat_opened: true, city: 'Lima', country: 'PE', device: 'mobile', browser: 'Safari', os: 'iOS' },
    { id: 's1b', visitor_id: 'v1', started_at: '2026-11-30T13:55:00Z', chat_opened: false, city: 'Arequipa', country: 'PE', device: 'desktop', browser: 'Chrome', os: 'Windows' },
    { id: 's1a', visitor_id: 'v1', started_at: '2026-11-29T10:00:00Z', chat_opened: true, city: 'Arequipa', country: 'PE', device: 'desktop', browser: 'Chrome', os: 'Windows' },
  ]

  it('keeps visitors who came back or opened the bot and have no lead, newest first', () => {
    const hot = pickHotVisitors(visitors, sessions, 10)
    expect(hot.map((v) => v.visitorId)).toEqual(['v2', 'v1'])
    expect(hot[0]).toEqual({
      visitorId: 'v2',
      sessions: 1,
      chatOpened: true,
      lastSeenAt: '2026-11-30T14:30:00Z',
      lastSessionId: 's2',
      city: 'Lima',
      country: 'PE',
      device: 'mobile',
      browser: 'Safari',
      os: 'iOS',
    })
    expect(hot[1]).toMatchObject({ visitorId: 'v1', sessions: 3, chatOpened: true, lastSessionId: 's1b' })
  })

  it('respects the limit', () => {
    expect(pickHotVisitors(visitors, sessions, 1)).toHaveLength(1)
  })
})

describe('shapeTimelineEvent', () => {
  it('maps a row', () => {
    expect(
      shapeTimelineEvent({
        id: 7,
        ts: '2026-11-30T14:50:03Z',
        type: 'click',
        path: '/',
        title: null,
        link_text: 'Ver servicio',
        link_section: 'Servicios',
        link_url: 'https://ainative.solmitsac.net/',
        link_type: 'subpagina',
      }),
    ).toEqual({
      id: 7,
      ts: '2026-11-30T14:50:03Z',
      type: 'click',
      path: '/',
      title: null,
      linkText: 'Ver servicio',
      linkSection: 'Servicios',
      linkUrl: 'https://ainative.solmitsac.net/',
      linkType: 'subpagina',
    })
  })
})
