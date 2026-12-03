import { describe, expect, it } from 'vitest'

import type { Ga4FilterExpression } from '@/lib/ga4/client'
import {
  EXCLUDED_SUBPAGE_PREFIXES,
  SOLMIT_HOSTS,
  buildClicksRequest,
  buildDevicesRequest,
  buildEventsRequest,
  buildGaBatches,
  buildGeoRequest,
  buildKpiRequest,
  buildPagesRequest,
  buildRealtimeRequest,
  buildSeriesRequest,
  siteFilter,
} from './requests'

const CUR = { from: '2026-11-01', to: '2026-11-30', days: 30 }
const PREV = { from: '2026-10-02', to: '2026-10-31', days: 30 }

/** Flattens every leaf filter of an expression, noting whether it sits under a NOT. */
function leaves(expr: Ga4FilterExpression | undefined, negated = false): { negated: boolean; filter: NonNullable<Extract<Ga4FilterExpression, { filter: unknown }>['filter']> }[] {
  if (!expr) return []
  if ('filter' in expr) return [{ negated, filter: expr.filter }]
  if ('notExpression' in expr) return leaves(expr.notExpression, !negated)
  const group = 'andGroup' in expr ? expr.andGroup : expr.orGroup
  return group.expressions.flatMap((e) => leaves(e, negated))
}

function expectSiteRestricted(expr: Ga4FilterExpression | undefined) {
  expect(expr && 'andGroup' in expr).toBe(true)
  const all = leaves(expr)
  const host = all.find((l) => l.filter.fieldName === 'hostName')
  expect(host?.negated).toBe(false)
  expect(host?.filter.inListFilter?.values).toEqual(SOLMIT_HOSTS)
  const excluded = all.filter((l) => l.filter.fieldName === 'pagePath')
  expect(excluded.map((l) => l.filter.stringFilter?.value)).toEqual(EXCLUDED_SUBPAGE_PREFIXES)
  expect(excluded.every((l) => l.negated && l.filter.stringFilter?.matchType === 'BEGINS_WITH')).toBe(true)
}

describe('siteFilter', () => {
  it('keeps only solmitsac.net hosts and drops the product subpages (andGroup)', () => {
    expect(SOLMIT_HOSTS).toEqual(['solmitsac.net', 'www.solmitsac.net'])
    expect(EXCLUDED_SUBPAGE_PREFIXES).toEqual([
      '/AI-Native',
      '/Automatizacion-Agentes-IA',
      '/DataShield',
      '/DevSecOps-AI-Security',
      '/Insurance-AI',
      '/Outsourcing-Especialistas-TI',
    ])
    expectSiteRestricted(siteFilter())
  })

  it('matches subpage paths case-insensitively', () => {
    const excluded = leaves(siteFilter()).filter((l) => l.filter.fieldName === 'pagePath')
    expect(excluded.every((l) => l.filter.stringFilter?.caseSensitive === false)).toBe(true)
  })
})

describe('report request builders', () => {
  it('restricts every GA4 report to the Solmit site', () => {
    for (const req of [
      buildKpiRequest(CUR, PREV),
      buildEventsRequest(CUR, PREV),
      buildSeriesRequest(CUR, 'day'),
      buildPagesRequest(CUR),
      buildDevicesRequest(CUR),
      buildGeoRequest(CUR),
      buildClicksRequest(CUR),
      ...buildGaBatches(CUR, PREV, 'day').flat(),
    ]) {
      expectSiteRestricted(req.dimensionFilter)
    }
  })

  it('KPI and event reports compare current vs previous via two named date ranges', () => {
    const kpi = buildKpiRequest(CUR, PREV)
    expect(kpi.dateRanges).toEqual([
      { startDate: '2026-11-01', endDate: '2026-11-30', name: 'current' },
      { startDate: '2026-10-02', endDate: '2026-10-31', name: 'previous' },
    ])
    expect(kpi.metrics?.map((m) => m.name)).toEqual([
      'activeUsers',
      'sessions',
      'screenPageViews',
      'averageSessionDuration',
      'engagementRate',
    ])
    const events = buildEventsRequest(CUR, PREV)
    expect(events.dimensions).toEqual([{ name: 'eventName' }])
    const eventFilter = leaves(events.dimensionFilter).find((l) => l.filter.fieldName === 'eventName')
    expect(eventFilter?.filter.inListFilter?.values).toEqual(['click_link', 'start_chat', 'generate_lead'])
  })

  it('click report filters eventName == click_link and asks for the link custom dimensions', () => {
    const req = buildClicksRequest(CUR)
    const eventFilter = leaves(req.dimensionFilter).find((l) => l.filter.fieldName === 'eventName')
    expect(eventFilter).toEqual({
      negated: false,
      filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: 'click_link' } },
    })
    expect(req.dimensions?.map((d) => d.name)).toEqual([
      'customEvent:link_section',
      'customEvent:link_text',
      'customEvent:link_type',
      'customEvent:link_url',
    ])
    expect(req.metrics?.map((m) => m.name)).toEqual(['eventCount', 'totalUsers'])
  })

  it('series uses date or dateHour depending on granularity', () => {
    expect(buildSeriesRequest(CUR, 'day').dimensions).toEqual([{ name: 'date' }])
    expect(buildSeriesRequest(CUR, 'hour').dimensions).toEqual([{ name: 'dateHour' }])
  })

  it('pages/geo ask for the right dimensions', () => {
    expect(buildPagesRequest(CUR).dimensions).toEqual([{ name: 'pagePath' }, { name: 'pageTitle' }])
    expect(buildGeoRequest(CUR).dimensions).toEqual([
      { name: 'countryId' },
      { name: 'country' },
      { name: 'region' },
      { name: 'city' },
    ])
  })

  it('splits the core reports into GA4 batches of at most 5', () => {
    const batches = buildGaBatches(CUR, PREV, 'day')
    expect(batches.every((b) => b.length <= 5)).toBe(true)
    expect(batches.flat()).toHaveLength(7)
  })

  it('realtime asks for active users', () => {
    expect(buildRealtimeRequest().metrics).toEqual([{ name: 'activeUsers' }])
  })
})
