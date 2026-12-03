import { compare } from '@/lib/dashboard/overview'
import type { Ga4ReportResponse } from '@/lib/ga4/client'

import { summarizeGeo } from './geo'
import { addDays } from './range'
import { CHAT_EVENT, CLICK_DIMENSIONS, CLICK_EVENT, LEAD_EVENT } from './requests'
import type {
  ClickRow,
  ClicksSection,
  Delta,
  GaEvents,
  GaKpis,
  GaSection,
  GeoRow,
  Granularity,
  PageRow,
  ResolvedRange,
  SeriesPoint,
  ShareRow,
} from './types'

interface FlatRow {
  dims: Record<string, string>
  mets: Record<string, number>
}

const finite = (n: number) => (Number.isFinite(n) ? n : 0)

/** GA4 rows → `{dims, mets}` keyed by header name; metrics parsed, never NaN. */
export function flattenRows(res: Ga4ReportResponse | undefined): FlatRow[] {
  if (!res?.rows?.length) return []
  const dimNames = (res.dimensionHeaders ?? []).map((h) => h.name)
  const metNames = (res.metricHeaders ?? []).map((h) => h.name)
  return res.rows.map((row) => {
    const dims: Record<string, string> = {}
    const mets: Record<string, number> = {}
    dimNames.forEach((name, i) => {
      dims[name] = row.dimensionValues?.[i]?.value ?? ''
    })
    metNames.forEach((name, i) => {
      mets[name] = finite(Number.parseFloat(row.metricValues?.[i]?.value ?? '0'))
    })
    return { dims, mets }
  })
}

/** "(not set)" / empty → null. */
function orNull(value: string | undefined): string | null {
  if (value == null) return null
  const v = value.trim()
  return v === '' || v === '(not set)' ? null : v
}

export function kpiDelta(current: number, previous: number, lowerIsBetter = false): Delta {
  const c = finite(current)
  const p = finite(previous)
  return { current: c, previous: p, change: compare(c, p, lowerIsBetter) }
}

function byPeriod(rows: FlatRow[]) {
  const current = rows.filter((r) => (r.dims.dateRange ?? 'current') === 'current')
  const previous = rows.filter((r) => r.dims.dateRange === 'previous')
  return { current, previous }
}

const metricOf = (rows: FlatRow[], name: string) => rows.reduce((s, r) => s + (r.mets[name] ?? 0), 0)

export function shapeKpis(res: Ga4ReportResponse | undefined): GaKpis {
  const { current, previous } = byPeriod(flattenRows(res))
  const d = (name: string) => kpiDelta(metricOf(current, name), metricOf(previous, name))
  return {
    visitors: d('activeUsers'),
    sessions: d('sessions'),
    pageViews: d('screenPageViews'),
    avgSessionDuration: d('averageSessionDuration'),
    engagementRate: d('engagementRate'),
  }
}

export function shapeEvents(res: Ga4ReportResponse | undefined): GaEvents {
  const { current, previous } = byPeriod(flattenRows(res))
  const of = (rows: FlatRow[], event: string, metric: string) =>
    metricOf(rows.filter((r) => r.dims.eventName === event), metric)
  const d = (event: string) => kpiDelta(of(current, event, 'eventCount'), of(previous, event, 'eventCount'))
  return {
    clicks: d(CLICK_EVENT),
    clickUsers: of(current, CLICK_EVENT, 'totalUsers'),
    chats: d(CHAT_EVENT),
    chatUsers: of(current, CHAT_EVENT, 'totalUsers'),
    generateLead: d(LEAD_EVENT),
  }
}

/** `20261130` → `2026-11-30`; `2026113009` → `2026-11-30T09`. */
function gaDateKey(value: string): string {
  const day = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
  return value.length >= 10 ? `${day}T${value.slice(8, 10)}` : day
}

export function shapeSeries(
  res: Ga4ReportResponse | undefined,
  range: ResolvedRange,
  granularity: Granularity,
): SeriesPoint[] {
  const dim = granularity === 'hour' ? 'dateHour' : 'date'
  const byKey = new Map<string, SeriesPoint>()
  for (const r of flattenRows(res)) {
    const key = gaDateKey(r.dims[dim] ?? '')
    const p = byKey.get(key) ?? { key, visitors: 0, sessions: 0, pageViews: 0 }
    p.visitors += r.mets.activeUsers ?? 0
    p.sessions += r.mets.sessions ?? 0
    p.pageViews += r.mets.screenPageViews ?? 0
    byKey.set(key, p)
  }
  const keys: string[] = []
  for (let i = 0; i < range.days; i++) {
    const day = addDays(range.from, i)
    if (granularity === 'hour') {
      for (let h = 0; h < 24; h++) keys.push(`${day}T${String(h).padStart(2, '0')}`)
    } else {
      keys.push(day)
    }
  }
  return keys.map((key) => byKey.get(key) ?? { key, visitors: 0, sessions: 0, pageViews: 0 })
}

export function shapePages(res: Ga4ReportResponse | undefined, limit = 20): PageRow[] {
  const byPath = new Map<string, { title: string; titleViews: number; views: number; users: number; engagement: number }>()
  for (const r of flattenRows(res)) {
    const path = r.dims.pagePath || '/'
    const views = r.mets.screenPageViews ?? 0
    const title = orNull(r.dims.pageTitle) ?? path
    const p = byPath.get(path) ?? { title, titleViews: -1, views: 0, users: 0, engagement: 0 }
    if (views > p.titleViews) {
      p.title = title
      p.titleViews = views
    }
    p.views += views
    p.users += r.mets.activeUsers ?? 0
    p.engagement += r.mets.userEngagementDuration ?? 0
    byPath.set(path, p)
  }
  return [...byPath.entries()]
    .map(([path, p]) => ({
      path,
      title: p.title,
      views: p.views,
      users: p.users,
      avgEngagementSeconds: p.users > 0 ? p.engagement / p.users : 0,
    }))
    .sort((a, b) => b.views - a.views)
    .slice(0, limit)
}

/** Single-dimension share reports (channel, device). */
export function shapeShares(res: Ga4ReportResponse | undefined): ShareRow[] {
  const dimName = res?.dimensionHeaders?.[0]?.name ?? ''
  return flattenRows(res)
    .map((r) => ({ name: orNull(r.dims[dimName]), users: r.mets.activeUsers ?? 0, sessions: r.mets.sessions ?? 0 }))
    .sort((a, b) => b.users - a.users)
}

export function shapeGeo(res: Ga4ReportResponse | undefined): GeoRow[] {
  return flattenRows(res).map((r) => ({
    countryId: orNull(r.dims.countryId),
    country: orNull(r.dims.country),
    region: orNull(r.dims.region),
    city: orNull(r.dims.city),
    users: r.mets.activeUsers ?? 0,
  }))
}

export function shapeClicks(res: Ga4ReportResponse | undefined, linkLimit = 50): ClicksSection {
  const [sectionDim, textDim, typeDim, urlDim] = CLICK_DIMENSIONS
  const links: ClickRow[] = flattenRows(res).map((r) => ({
    section: orNull(r.dims[sectionDim]),
    text: orNull(r.dims[textDim]),
    type: orNull(r.dims[typeDim]),
    url: orNull(r.dims[urlDim]),
    clicks: r.mets.eventCount ?? 0,
    users: r.mets.totalUsers ?? 0,
  }))
  const sections = new Map<string, { section: string | null; clicks: number }>()
  for (const l of links) {
    const key = l.section ?? '\u0000'
    const s = sections.get(key) ?? { section: l.section, clicks: 0 }
    s.clicks += l.clicks
    sections.set(key, s)
  }
  return {
    total: links.reduce((s, l) => s + l.clicks, 0),
    bySection: [...sections.values()].sort((a, b) => b.clicks - a.clicks).slice(0, 12),
    links: [...links].sort((a, b) => b.clicks - a.clicks).slice(0, linkLimit),
  }
}

/** Reads the two `buildGaBatches` batches back, in the same order. */
export function shapeGaSection(
  batchA: Ga4ReportResponse[] | undefined,
  batchB: Ga4ReportResponse[] | undefined,
  range: ResolvedRange,
  granularity: Granularity,
): GaSection {
  const [kpis, events, series, pages, channels] = batchA ?? []
  const [devices, geo] = batchB ?? []
  return {
    kpis: shapeKpis(kpis),
    events: shapeEvents(events),
    series: shapeSeries(series, range, granularity),
    pages: shapePages(pages),
    channels: shapeShares(channels),
    devices: shapeShares(devices),
    geo: summarizeGeo(shapeGeo(geo)),
  }
}
