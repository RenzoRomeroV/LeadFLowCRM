import { describe, expect, it } from 'vitest'

import { Ga4Error } from '@/lib/ga4/client'
import { assembleReport, buildFunnel, type ReportDeps } from './report'
import { shapeGaSection } from './shape'
import type { ClicksSection, CrmSection, GaSection } from './types'

const RANGE = { from: '2026-11-01', to: '2026-11-30', days: 30 }
const PREV = { from: '2026-10-02', to: '2026-10-31', days: 30 }

function gaSection(visitors: number, prevVisitors: number, clickUsers: number, chatUsers: number): GaSection {
  const base = shapeGaSection(undefined, undefined, RANGE, 'day')
  return {
    ...base,
    kpis: { ...base.kpis, visitors: { current: visitors, previous: prevVisitors, change: { percent: null, trend: 'flat', tone: 'neutral' } } },
    events: { ...base.events, clickUsers, chatUsers },
  }
}

const CLICKS: ClicksSection = { total: 4, bySection: [{ section: 'Servicios', clicks: 4 }], links: [] }
const CRM: CrmSection = { leads: [], count: 2, previousCount: 1, withDeal: 1, won: 0 }

function deps(overrides: Partial<ReportDeps> = {}): ReportDeps {
  return {
    fetchGa: async () => gaSection(20, 10, 8, 3),
    fetchClicks: async () => CLICKS,
    fetchRealtime: async () => ({ activeUsers: 1 }),
    fetchCrm: async () => CRM,
    now: () => new Date('2026-11-30T17:00:00Z'),
    ...overrides,
  }
}

describe('assembleReport', () => {
  it('combines GA4, clicks, realtime and CRM with no failures', async () => {
    const r = await assembleReport(RANGE, deps())
    expect(r.range).toEqual(RANGE)
    expect(r.previous).toEqual(PREV)
    expect(r.granularity).toBe('day')
    expect(r.generatedAt).toBe('2026-11-30T17:00:00.000Z')
    expect(r.failed).toEqual([])
    expect(r.realtime).toEqual({ activeUsers: 1 })
    expect(r.clicks).toBe(CLICKS)
    expect(r.summary.botLeads).toMatchObject({ current: 2, previous: 1, change: { percent: 100 } })
    expect(r.summary.conversion).toMatchObject({ current: 0.1, previous: 0.1 })
  })

  it('still returns the CRM part when GA4 fails, flagging the GA sections', async () => {
    const r = await assembleReport(
      RANGE,
      deps({
        fetchGa: async () => {
          throw new Ga4Error('quota', 'quota exhausted', 429)
        },
        fetchClicks: async () => {
          throw new Ga4Error('timeout', 'slow')
        },
      }),
    )
    expect(r.ga).toBeNull()
    expect(r.clicks).toBeNull()
    expect(r.crm).toBe(CRM)
    expect(r.failed).toEqual([
      { section: 'ga', code: 'quota' },
      { section: 'clicks', code: 'timeout' },
    ])
    expect(r.summary.botLeads?.current).toBe(2)
    expect(r.summary.conversion).toBeNull()
    expect(r.funnel.map((s) => s.value)).toEqual([null, null, null, 2, 1, 0])
  })

  it('still returns GA4 when the CRM query fails', async () => {
    const r = await assembleReport(
      RANGE,
      deps({
        fetchCrm: async () => {
          throw new Error('db down')
        },
      }),
    )
    expect(r.ga?.kpis.visitors.current).toBe(20)
    expect(r.crm).toBeNull()
    expect(r.failed).toEqual([{ section: 'crm', code: 'error' }])
    expect(r.summary.botLeads).toBeNull()
    expect(r.funnel.map((s) => s.value)).toEqual([20, 8, 3, null, null, null])
  })

  it('a realtime failure only drops the live badge', async () => {
    const r = await assembleReport(
      RANGE,
      deps({
        fetchRealtime: async () => {
          throw new Ga4Error('bad_request', 'nope', 400)
        },
      }),
    )
    expect(r.realtime).toBeNull()
    expect(r.ga).not.toBeNull()
    expect(r.failed).toEqual([{ section: 'realtime', code: 'bad_request' }])
  })

  it('uses hourly granularity for a single day', async () => {
    const r = await assembleReport({ from: '2026-11-30', to: '2026-11-30', days: 1 }, deps())
    expect(r.granularity).toBe('hour')
  })
})

describe('buildFunnel', () => {
  it('has no conversion when there are no visitors (no NaN)', () => {
    const r = buildFunnel(gaSection(0, 0, 0, 0), { ...CRM, count: 0, withDeal: 0, won: 0 })
    expect(r.map((s) => s.key)).toEqual(['visitors', 'clicked', 'openedBot', 'leads', 'withDeal', 'won'])
    expect(r.map((s) => s.value)).toEqual([0, 0, 0, 0, 0, 0])
  })
})
