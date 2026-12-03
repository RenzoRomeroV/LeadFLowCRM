import { compare } from '@/lib/dashboard/overview'
import { Ga4Error } from '@/lib/ga4/client'

import { granularityFor, previousRange } from './range'
import { kpiDelta } from './shape'
import type {
  ClicksSection,
  CrmSection,
  FunnelStep,
  GaSection,
  HistorySection,
  Granularity,
  ResolvedRange,
  SectionFailure,
  SectionKey,
  TrackingReport,
} from './types'

export interface ReportDeps {
  fetchGa(range: ResolvedRange, previous: ResolvedRange, granularity: Granularity): Promise<GaSection>
  fetchClicks(range: ResolvedRange): Promise<ClicksSection>
  fetchRealtime(): Promise<{ activeUsers: number }>
  fetchCrm(range: ResolvedRange, previous: ResolvedRange): Promise<CrmSection>
  /** Optional: per-minute timeline. Omitted → `history` stays null without counting as a failure. */
  fetchHistory?(range: ResolvedRange): Promise<HistorySection>
  now(): Date
}

function failureCode(reason: unknown): string {
  return reason instanceof Ga4Error ? reason.code : 'error'
}

export function buildFunnel(ga: GaSection | null, crm: CrmSection | null): FunnelStep[] {
  return [
    { key: 'visitors', value: ga ? ga.kpis.visitors.current : null },
    { key: 'clicked', value: ga ? ga.events.clickUsers : null },
    { key: 'openedBot', value: ga ? ga.events.chatUsers : null },
    { key: 'leads', value: crm ? crm.count : null },
    { key: 'withDeal', value: crm ? crm.withDeal : null },
    { key: 'won', value: crm ? crm.won : null },
  ]
}

const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null)

/**
 * Runs every source in parallel; one failing never sinks the others. The
 * failed ones come back as `null` plus an entry in `failed` so the page can
 * say which part is missing instead of showing zeros.
 */
export async function assembleReport(range: ResolvedRange, deps: ReportDeps): Promise<TrackingReport> {
  const previous = previousRange(range)
  const granularity = granularityFor(range)

  const [ga, clicks, realtime, crm, history] = await Promise.allSettled([
    deps.fetchGa(range, previous, granularity),
    deps.fetchClicks(range),
    deps.fetchRealtime(),
    deps.fetchCrm(range, previous),
    deps.fetchHistory ? deps.fetchHistory(range) : Promise.resolve(null),
  ])

  const failed: SectionFailure[] = []
  const take = <T>(section: SectionKey, r: PromiseSettledResult<T>): T | null => {
    if (r.status === 'fulfilled') return r.value
    failed.push({ section, code: failureCode(r.reason) })
    if (!(r.reason instanceof Ga4Error)) console.error(`[tracking-solmit] ${section} failed:`, r.reason)
    else console.warn(`[tracking-solmit] ${section} failed (${r.reason.code}): ${r.reason.message}`)
    return null
  }

  const gaSection = take('ga', ga)
  const clicksSection = take('clicks', clicks)
  const realtimeSection = take('realtime', realtime)
  const crmSection = take('crm', crm)
  const historySection = take('history', history)

  const botLeads = crmSection ? kpiDelta(crmSection.count, crmSection.previousCount) : null
  let conversion: TrackingReport['summary']['conversion'] = null
  if (gaSection && crmSection) {
    const current = rate(crmSection.count, gaSection.kpis.visitors.current)
    const prev = rate(crmSection.previousCount, gaSection.kpis.visitors.previous)
    conversion = { current, previous: prev, change: compare(current, prev) }
  }

  return {
    range,
    previous,
    granularity,
    generatedAt: deps.now().toISOString(),
    ga: gaSection,
    clicks: clicksSection,
    realtime: realtimeSection,
    crm: crmSection,
    history: historySection,
    summary: { botLeads, conversion },
    funnel: buildFunnel(gaSection, crmSection),
    failed,
  }
}
