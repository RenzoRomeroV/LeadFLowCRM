import type { SupabaseClient } from '@supabase/supabase-js'

import { getGa4Client, type Ga4Client } from '@/lib/ga4/client'

import { createTtlCache } from './cache'
import {
  LEAD_COLUMNS,
  SOLMIT_LEADS_OR_FILTER,
  buildCrmSection,
  type DealRow,
  type LeadRow,
  type PipelineRow,
  type StageRow,
} from './leads'
import { rangeToUtcBounds } from './range'
import { assembleReport, type ReportDeps } from './report'
import { shapeHistory, shapeLive } from './activity'
import {
  buildClicksRequest,
  buildGaBatches,
  buildHistoryRequest,
  buildLiveRequest,
  buildRealtimeRequest,
} from './requests'
import { shapeClicks, shapeGaSection } from './shape'
import type { CrmSection, LiveActivity, ResolvedRange, TrackingReport } from './types'

const REPORT_TTL_MS = 10 * 60_000
const REALTIME_TTL_MS = 60_000

const reportCache = createTtlCache<TrackingReport>({ ttlMs: REPORT_TTL_MS, max: 50 })
const realtimeCache = createTtlCache<{ activeUsers: number }>({ ttlMs: REALTIME_TTL_MS, max: 1 })
const LIVE_TTL_MS = 30_000
const liveCache = createTtlCache<LiveActivity>({ ttlMs: LIVE_TTL_MS, max: 1 })
/** At most this many GA4 requests in flight at once for one report load. */
const MAX_CONCURRENT_GA = 3

/** Wraps a GA4 client so no more than `max` requests run at the same time. */
export function limitConcurrency(client: Ga4Client, max = MAX_CONCURRENT_GA): Ga4Client {
  let active = 0
  const waiting: (() => void)[] = []
  async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve))
    active++
    try {
      return await fn()
    } finally {
      active--
      waiting.shift()?.()
    }
  }
  return {
    runReport: (b) => run(() => client.runReport(b)),
    runRealtimeReport: (b) => run(() => client.runRealtimeReport(b)),
    batchRunReports: (r) => run(() => client.batchRunReports(r)),
  }
}

/** Last-30-minutes activity with Lima clock times; cached 30 s. */
export async function getLiveActivity(client: Ga4Client = getGa4Client()): Promise<LiveActivity> {
  const cached = liveCache.get('live')
  if (cached) return cached
  const res = await client.runRealtimeReport(buildLiveRequest())
  const now = new Date()
  const value = { generatedAt: now.toISOString(), rows: shapeLive(res, now) }
  liveCache.set('live', value)
  return value
}

export function gaFetchers(client: Ga4Client): Pick<ReportDeps, 'fetchGa' | 'fetchClicks' | 'fetchRealtime' | 'fetchHistory'> {
  return {
    async fetchGa(range, previous, granularity) {
      const [a, b] = buildGaBatches(range, previous, granularity)
      const [resA, resB] = await Promise.all([client.batchRunReports(a), client.batchRunReports(b)])
      return shapeGaSection(resA.reports, resB.reports, range, granularity)
    },
    async fetchClicks(range) {
      return shapeClicks(await client.runReport(buildClicksRequest(range)))
    },
    async fetchHistory(range) {
      return shapeHistory(await client.runReport(buildHistoryRequest(range)))
    },
    async fetchRealtime() {
      const cached = realtimeCache.get('realtime')
      if (cached) return cached
      const res = await client.runRealtimeReport(buildRealtimeRequest())
      const activeUsers = Number.parseInt(res.rows?.[0]?.metricValues?.[0]?.value ?? '0', 10) || 0
      const value = { activeUsers }
      realtimeCache.set('realtime', value)
      return value
    },
  }
}

/** Solmit-site bot leads of the account + the pipeline state of their contacts. RLS-scoped client. */
export async function fetchCrmSection(
  db: SupabaseClient,
  accountId: string,
  range: ResolvedRange,
  previous: ResolvedRange,
): Promise<CrmSection> {
  const cur = rangeToUtcBounds(range)
  const prev = rangeToUtcBounds(previous)

  const [leadsRes, prevRes] = await Promise.all([
    db
      .from('landing_leads')
      .select(LEAD_COLUMNS)
      .eq('account_id', accountId)
      .or(SOLMIT_LEADS_OR_FILTER)
      .gte('created_at', cur.startIso)
      .lt('created_at', cur.endIso)
      .order('created_at', { ascending: false })
      .limit(1000),
    db
      .from('landing_leads')
      .select('source_page, project')
      .eq('account_id', accountId)
      .or(SOLMIT_LEADS_OR_FILTER)
      .gte('created_at', prev.startIso)
      .lt('created_at', prev.endIso)
      .limit(5000),
  ])
  if (leadsRes.error) throw leadsRes.error
  if (prevRes.error) throw prevRes.error

  const leads = (leadsRes.data ?? []) as LeadRow[]
  const contactIds = [...new Set(leads.map((l) => l.contact_id).filter((id): id is string => !!id))]

  let deals: DealRow[] = []
  let stages: StageRow[] = []
  let pipelines: PipelineRow[] = []
  if (contactIds.length > 0) {
    const dealsRes = await db
      .from('deals')
      .select('id, contact_id, status, stage_id, pipeline_id, updated_at, created_at')
      .eq('account_id', accountId)
      .in('contact_id', contactIds)
    if (dealsRes.error) throw dealsRes.error
    deals = (dealsRes.data ?? []) as DealRow[]

    const stageIds = [...new Set(deals.map((d) => d.stage_id).filter((id): id is string => !!id))]
    const pipelineIds = [...new Set(deals.map((d) => d.pipeline_id).filter((id): id is string => !!id))]
    const [stagesRes, pipelinesRes] = await Promise.all([
      stageIds.length
        ? db.from('pipeline_stages').select('id, name, color').in('id', stageIds)
        : Promise.resolve({ data: [], error: null }),
      pipelineIds.length
        ? db.from('pipelines').select('id, name').in('id', pipelineIds)
        : Promise.resolve({ data: [], error: null }),
    ])
    if (stagesRes.error) throw stagesRes.error
    if (pipelinesRes.error) throw pipelinesRes.error
    stages = (stagesRes.data ?? []) as StageRow[]
    pipelines = (pipelinesRes.data ?? []) as PipelineRow[]
  }

  return buildCrmSection({
    leads,
    previousLeads: (prevRes.data ?? []) as { source_page: string | null; project: string | null }[],
    deals,
    stages,
    pipelines,
  })
}

/**
 * The full module report for one range. Complete reports are cached for
 * 10 minutes per (account, from, to) to spare the GA4 quota; a report with
 * a failed section is not cached, so the next load retries. The live
 * "visitors now" figure is refreshed on its own 1-minute cache.
 */
export async function getTrackingReport({
  supabase,
  accountId,
  range,
}: {
  supabase: SupabaseClient
  accountId: string
  range: ResolvedRange
}): Promise<TrackingReport> {
  const fetchers = gaFetchers(limitConcurrency(getGa4Client()))
  const key = `${accountId}|${range.from}|${range.to}`

  const cached = reportCache.get(key)
  if (cached) {
    const realtime = await fetchers.fetchRealtime().catch(() => cached.realtime)
    return { ...cached, realtime }
  }

  const report = await assembleReport(range, {
    ...fetchers,
    fetchCrm: (r, p) => fetchCrmSection(supabase, accountId, r, p),
    now: () => new Date(),
  })
  if (report.failed.every((f) => f.section === 'realtime')) reportCache.set(key, report)
  return report
}
