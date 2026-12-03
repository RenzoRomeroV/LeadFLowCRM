import { describe, expect, it } from 'vitest'

import type { Ga4ReportResponse } from '@/lib/ga4/client'
import { buildHistoryRequest, buildLiveRequest, siteFilter } from './requests'
import { eventLabelKey, minutesAgoToLimaTime, shapeHistory, shapeLive } from './activity'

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

describe('minutesAgoToLimaTime', () => {
  it('converts to Lima (UTC-5) wall clock relative to the response time', () => {
    const now = new Date('2026-11-30T15:47:30Z') // 10:47 Lima
    expect(minutesAgoToLimaTime(now, 0)).toBe('10:47')
    expect(minutesAgoToLimaTime(now, 7)).toBe('10:40')
    expect(minutesAgoToLimaTime(now, 29)).toBe('10:18')
  })

  it('crosses midnight and pads', () => {
    const now = new Date('2026-12-01T05:02:00Z') // 00:02 Lima
    expect(minutesAgoToLimaTime(now, 0)).toBe('00:02')
    expect(minutesAgoToLimaTime(now, 5)).toBe('23:57')
  })
})

describe('buildLiveRequest', () => {
  it('uses at most 4 dimensions, no unsupported ones, and orders newest first', () => {
    const req = buildLiveRequest()
    const dims = req.dimensions?.map((d) => d.name) ?? []
    expect(dims).toEqual(['minutesAgo', 'eventName', 'deviceCategory', 'city'])
    expect(dims.length).toBeLessThanOrEqual(4)
    expect(dims.some((d) => d.startsWith('customEvent:') || d === 'hostName')).toBe(false)
    expect(req.metrics).toEqual([{ name: 'eventCount' }])
    expect(req.orderBys).toEqual([{ dimension: { dimensionName: 'minutesAgo' } }])
  })
})

describe('buildHistoryRequest', () => {
  const req = buildHistoryRequest({ from: '2026-11-24', to: '2026-11-30' })
  it('asks for the per-minute dimensions within the 9-dimension limit (filters included)', () => {
    const dims = req.dimensions?.map((d) => d.name) ?? []
    expect(dims).toEqual([
      'dateHourMinute',
      'eventName',
      'city',
      'deviceCategory',
      'pagePath',
      'customEvent:link_text',
      'customEvent:link_section',
      'customEvent:link_type',
    ])
    // GA4 counts the filter fields too (hostName, pagePath, eventName): max 9 distinct.
    const filterFields = ['hostName', 'pagePath', 'eventName']
    expect(new Set([...dims, ...filterFields]).size).toBeLessThanOrEqual(9)
    expect(req.metrics).toEqual([{ name: 'eventCount' }])
    expect(req.dateRanges).toEqual([{ startDate: '2026-11-24', endDate: '2026-11-30' }])
    expect(req.orderBys).toEqual([{ dimension: { dimensionName: 'dateHourMinute' }, desc: true }])
    expect(req.limit).toBe(300)
  })

  it('keeps the host + subpage exclusion and only the five visit events', () => {
    const base = siteFilter()
    const expr = req.dimensionFilter
    expect(expr && 'andGroup' in expr).toBe(true)
    if (!expr || !('andGroup' in expr)) return
    const exprs = expr.andGroup.expressions
    expect(exprs.slice(0, 2)).toEqual('andGroup' in base ? base.andGroup.expressions : [])
    expect(exprs[2]).toEqual({
      filter: {
        fieldName: 'eventName',
        inListFilter: { values: ['session_start', 'page_view', 'click_link', 'start_chat', 'generate_lead'] },
      },
    })
  })
})

describe('eventLabelKey', () => {
  it('maps the known events and falls back to other', () => {
    expect(eventLabelKey('page_view')).toBe('page_view')
    expect(eventLabelKey('click_link')).toBe('click_link')
    expect(eventLabelKey('weird_event')).toBe('other')
  })
})

describe('shapeLive', () => {
  const now = new Date('2026-11-30T15:47:30Z')
  const dims = ['minutesAgo', 'eventName', 'deviceCategory', 'city']
  it('lists newest first with Lima times and hides noise events', () => {
    const res = report(dims, ['eventCount'], [
      ['03', 'page_view', 'desktop', 'Lima', 2],
      ['00', 'click_link', 'mobile', '(not set)', 1],
      ['00', 'user_engagement', 'mobile', 'Lima', 4],
      ['00', 'click', 'mobile', 'Lima', 1],
      ['05', 'start_chat', 'desktop', 'Cusco', 1],
    ])
    const rows = shapeLive(res, now)
    expect(rows.map((r) => [r.time, r.event, r.count, r.city])).toEqual([
      ['10:47', 'click_link', 1, null],
      ['10:44', 'page_view', 2, 'Lima'],
      ['10:42', 'start_chat', 1, 'Cusco'],
    ])
  })

  it('shows the noise events when nothing else happened', () => {
    const res = report(dims, ['eventCount'], [['01', 'user_engagement', 'mobile', 'Lima', 3]])
    expect(shapeLive(res, now).map((r) => r.event)).toEqual(['user_engagement'])
  })

  it('is empty for an empty response', () => {
    expect(shapeLive({ dimensionHeaders: [], metricHeaders: [] }, now)).toEqual([])
    expect(shapeLive(undefined, now)).toEqual([])
  })
})

describe('shapeHistory', () => {
  const dims = [
    'dateHourMinute',
    'eventName',
    'city',
    'deviceCategory',
    'pagePath',
    'customEvent:link_text',
    'customEvent:link_section',
    'customEvent:link_type',
  ]
  it('groups by day, newest first, parsing the minute key', () => {
    const res = report(dims, ['eventCount'], [
      ['202611301047', 'click_link', 'Lima', 'desktop', '/', 'Ver producto', 'Productos', 'externo', 1],
      ['202611301045', 'session_start', 'Lima', 'desktop', '/', '(not set)', '(not set)', '(not set)', 1],
      ['202611292359', 'page_view', '(not set)', 'mobile', '/nosotros', '(not set)', '(not set)', '(not set)', 2],
    ])
    const h = shapeHistory(res, 300)
    expect(h.total).toBe(3)
    expect(h.truncated).toBe(false)
    expect(h.days.map((d) => d.day)).toEqual(['2026-11-30', '2026-11-29'])
    expect(h.days[0].events[0]).toMatchObject({
      key: '2026-11-30T10:47',
      time: '10:47',
      event: 'click_link',
      city: 'Lima',
      device: 'desktop',
      pagePath: '/',
      linkText: 'Ver producto',
      linkSection: 'Productos',
      linkType: 'externo',
      count: 1,
    })
    expect(h.days[0].events[1]).toMatchObject({ time: '10:45', linkText: null })
    expect(h.days[1].events[0]).toMatchObject({ time: '23:59', city: null, count: 2 })
  })

  it('flags truncation at the limit and handles empty data', () => {
    const rows = Array.from({ length: 3 }, (_, i) => [`20261130100${i}`, 'page_view', 'Lima', 'desktop', 'x', '', '', '', 1])
    expect(shapeHistory(report(dims, ['eventCount'], rows), 3).truncated).toBe(true)
    expect(shapeHistory(undefined, 300)).toEqual({ days: [], total: 0, truncated: false })
  })

  it('ignores rows with a malformed minute key', () => {
    const res = report(dims, ['eventCount'], [['bad', 'page_view', 'Lima', 'desktop', 'x', '', '', '', 1]])
    expect(shapeHistory(res, 300).total).toBe(0)
  })
})
