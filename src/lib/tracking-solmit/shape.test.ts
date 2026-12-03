import { describe, expect, it } from 'vitest'

import type { Ga4ReportResponse } from '@/lib/ga4/client'
import {
  kpiDelta,
  shapeClicks,
  shapeEvents,
  shapeGaSection,
  shapeGeo,
  shapeKpis,
  shapePages,
  shapeSeries,
  shapeShares,
} from './shape'

function report(dims: string[], mets: string[], rows: (string | number)[][]): Ga4ReportResponse {
  return {
    dimensionHeaders: dims.map((name) => ({ name })),
    metricHeaders: mets.map((name) => ({ name })),
    rows: rows.map((r) => ({
      dimensionValues: r.slice(0, dims.length).map((v) => ({ value: String(v) })),
      metricValues: r.slice(dims.length).map((v) => ({ value: String(v) })),
    })),
  }
}

const EMPTY: Ga4ReportResponse = { dimensionHeaders: [], metricHeaders: [] }

describe('kpiDelta', () => {
  it('reports a percentage change against the previous period', () => {
    expect(kpiDelta(15, 10)).toEqual({ current: 15, previous: 10, change: { percent: 50, trend: 'up', tone: 'good' } })
  })

  it('never divides by a zero previous period', () => {
    expect(kpiDelta(5, 0).change).toEqual({ percent: null, trend: 'up', tone: 'good' })
    expect(kpiDelta(0, 0).change).toEqual({ percent: 0, trend: 'flat', tone: 'neutral' })
  })

  it('turns NaN/Infinity into 0', () => {
    expect(kpiDelta(Number.NaN, Number.POSITIVE_INFINITY)).toMatchObject({ current: 0, previous: 0 })
  })
})

describe('shapeKpis', () => {
  const mets = ['activeUsers', 'sessions', 'screenPageViews', 'averageSessionDuration', 'engagementRate']

  it('splits rows by the automatic dateRange dimension', () => {
    const res = report(['dateRange'], mets, [
      ['current', 19, 25, 60, 95.5, 0.62],
      ['previous', 10, 12, 30, 40, 0.5],
    ])
    const k = shapeKpis(res)
    expect(k.visitors).toMatchObject({ current: 19, previous: 10 })
    expect(k.sessions).toMatchObject({ current: 25, previous: 12 })
    expect(k.pageViews).toMatchObject({ current: 60, previous: 30 })
    expect(k.avgSessionDuration).toMatchObject({ current: 95.5, previous: 40 })
    expect(k.engagementRate).toMatchObject({ current: 0.62, previous: 0.5 })
  })

  it('treats a missing previous row (no traffic then) as zeros', () => {
    const k = shapeKpis(report(['dateRange'], mets, [['current', 3, 3, 4, 10, 1]]))
    expect(k.visitors).toEqual({ current: 3, previous: 0, change: { percent: null, trend: 'up', tone: 'good' } })
  })

  it('is all zeros for an empty response', () => {
    const k = shapeKpis(EMPTY)
    expect(Object.values(k).every((d) => d.current === 0 && d.previous === 0)).toBe(true)
  })
})

describe('shapeEvents', () => {
  it('reads click_link / start_chat / generate_lead counts and users per period', () => {
    const res = report(['eventName', 'dateRange'], ['eventCount', 'totalUsers'], [
      ['click_link', 'current', 40, 9],
      ['click_link', 'previous', 20, 5],
      ['start_chat', 'current', 6, 4],
      ['generate_lead', 'previous', 2, 2],
    ])
    const e = shapeEvents(res)
    expect(e.clicks).toMatchObject({ current: 40, previous: 20 })
    expect(e.clickUsers).toBe(9)
    expect(e.chats).toMatchObject({ current: 6, previous: 0 })
    expect(e.chatUsers).toBe(4)
    expect(e.generateLead).toMatchObject({ current: 0, previous: 2 })
  })

  it('is zero when the events were never sent', () => {
    const e = shapeEvents(EMPTY)
    expect(e).toMatchObject({ clickUsers: 0, chatUsers: 0, clicks: { current: 0 }, chats: { current: 0 } })
  })
})

describe('shapeSeries', () => {
  it('fills every day of the range, zero where GA has no row', () => {
    const res = report(['date'], ['activeUsers', 'sessions', 'screenPageViews'], [['20261102', 4, 5, 9]])
    const s = shapeSeries(res, { from: '2026-11-01', to: '2026-11-03', days: 3 }, 'day')
    expect(s).toEqual([
      { key: '2026-11-01', visitors: 0, sessions: 0, pageViews: 0 },
      { key: '2026-11-02', visitors: 4, sessions: 5, pageViews: 9 },
      { key: '2026-11-03', visitors: 0, sessions: 0, pageViews: 0 },
    ])
  })

  it('fills 24 hours for a one-day range', () => {
    const res = report(['dateHour'], ['activeUsers', 'sessions', 'screenPageViews'], [['2026113009', 2, 2, 3]])
    const s = shapeSeries(res, { from: '2026-11-30', to: '2026-11-30', days: 1 }, 'hour')
    expect(s).toHaveLength(24)
    expect(s[9]).toEqual({ key: '2026-11-30T09', visitors: 2, sessions: 2, pageViews: 3 })
    expect(s[0].visitors).toBe(0)
  })
})

describe('shapePages', () => {
  it('merges titles of the same path, computes average engagement time and sorts by views', () => {
    const res = report(['pagePath', 'pageTitle'], ['screenPageViews', 'activeUsers', 'userEngagementDuration'], [
      ['/', 'Solmit | Inicio', 30, 10, 300],
      ['/', 'Solmit', 5, 2, 20],
      ['/academia', 'Academia', 50, 0, 0],
    ])
    const pages = shapePages(res)
    expect(pages).toEqual([
      { path: '/academia', title: 'Academia', views: 50, users: 0, avgEngagementSeconds: 0 },
      { path: '/', title: 'Solmit | Inicio', views: 35, users: 12, avgEngagementSeconds: 320 / 12 },
    ])
  })
})

describe('shapeShares', () => {
  it('returns name/users/sessions sorted by users, (not set) labelled as null', () => {
    const res = report(['sessionDefaultChannelGroup'], ['activeUsers', 'sessions'], [
      ['Direct', 3, 4],
      ['Organic Search', 7, 8],
      ['(not set)', 1, 1],
    ])
    expect(shapeShares(res)).toEqual([
      { name: 'Organic Search', users: 7, sessions: 8 },
      { name: 'Direct', users: 3, sessions: 4 },
      { name: null, users: 1, sessions: 1 },
    ])
  })
})

describe('shapeGeo', () => {
  it('maps (not set) to null', () => {
    const res = report(['countryId', 'country', 'region', 'city'], ['activeUsers', 'sessions'], [
      ['PE', 'Peru', 'Lima Region', 'Lima', 5, 6],
      ['(not set)', '(not set)', '(not set)', '(not set)', 1, 1],
    ])
    expect(shapeGeo(res)).toEqual([
      { countryId: 'PE', country: 'Peru', region: 'Lima Region', city: 'Lima', users: 5 },
      { countryId: null, country: null, region: null, city: null, users: 1 },
    ])
  })
})

describe('shapeClicks', () => {
  const dims = ['customEvent:link_section', 'customEvent:link_text', 'customEvent:link_type', 'customEvent:link_url']

  it('ranks links and aggregates clicks per section', () => {
    const res = report(dims, ['eventCount', 'totalUsers'], [
      ['Servicios', 'Ver servicio', 'subpagina', 'https://solmitsac.net/AI-Native/', 7, 4],
      ['Servicios', 'Ver servicio', 'subpagina', 'https://solmitsac.net/Insurance-AI/', 3, 2],
      ['Contacto', 'WhatsApp', 'whatsapp', 'https://wa.me/51999', 9, 6],
      ['(not set)', '(not set)', '(not set)', '(not set)', 1, 1],
    ])
    const c = shapeClicks(res)
    expect(c.total).toBe(20)
    expect(c.bySection).toEqual([
      { section: 'Servicios', clicks: 10 },
      { section: 'Contacto', clicks: 9 },
      { section: null, clicks: 1 },
    ])
    expect(c.links[0]).toEqual({
      section: 'Contacto',
      text: 'WhatsApp',
      type: 'whatsapp',
      url: 'https://wa.me/51999',
      clicks: 9,
      users: 6,
    })
    expect(c.links.at(-1)).toMatchObject({ section: null, text: null, type: null, url: null })
  })

  it('is empty, not broken, when no click_link events exist', () => {
    expect(shapeClicks(EMPTY)).toEqual({ total: 0, bySection: [], links: [] })
  })
})

describe('shapeGaSection', () => {
  it('assembles the core reports in the batch order', () => {
    const range = { from: '2026-11-29', to: '2026-11-30', days: 2 }
    const section = shapeGaSection([EMPTY, EMPTY, EMPTY, EMPTY, EMPTY], [EMPTY, EMPTY], range, 'day')
    expect(section.series).toHaveLength(2)
    expect(section.pages).toEqual([])
    expect(section.channels).toEqual([])
    expect(section.devices).toEqual([])
    expect(section.geo.points).toEqual([])
    expect(section.kpis.visitors.current).toBe(0)
  })

  it('tolerates missing reports in a batch response', () => {
    const range = { from: '2026-11-30', to: '2026-11-30', days: 1 }
    const section = shapeGaSection(undefined, undefined, range, 'hour')
    expect(section.series).toHaveLength(24)
    expect(section.events.clicks.current).toBe(0)
  })
})
