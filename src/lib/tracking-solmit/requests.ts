import type { Ga4DateRange, Ga4FilterExpression, Ga4ReportRequest } from '@/lib/ga4/client'

import type { DateRangeYmd, Granularity } from './types'

/**
 * Only the real site counts: localhost, previews and any other host that
 * happens to load the GA tag are left out of every report.
 */
export const SOLMIT_HOSTS = ['solmitsac.net', 'www.solmitsac.net']

/**
 * Product microsites that live under solmitsac.net but are separate
 * products — their page views are not "the Solmit site" the boss asked
 * about. A click ON the main site that leads TO one of them still counts:
 * that event's pagePath is the main-site page where the click happened.
 */
export const EXCLUDED_SUBPAGE_PREFIXES = [
  '/AI-Native',
  '/Automatizacion-Agentes-IA',
  '/DataShield',
  '/DevSecOps-AI-Security',
  '/Insurance-AI',
  '/Outsourcing-Especialistas-TI',
]

export const CLICK_EVENT = 'click_link'
export const CHAT_EVENT = 'start_chat'
export const LEAD_EVENT = 'generate_lead'

export const CLICK_DIMENSIONS = [
  'customEvent:link_section',
  'customEvent:link_text',
  'customEvent:link_type',
  'customEvent:link_url',
] as const

/** Host allow-list AND not one of the product subpages. */
export function siteFilter(...extra: Ga4FilterExpression[]): Ga4FilterExpression {
  return {
    andGroup: {
      expressions: [
        { filter: { fieldName: 'hostName', inListFilter: { values: [...SOLMIT_HOSTS], caseSensitive: false } } },
        {
          notExpression: {
            orGroup: {
              expressions: EXCLUDED_SUBPAGE_PREFIXES.map((prefix) => ({
                filter: {
                  fieldName: 'pagePath',
                  stringFilter: { matchType: 'BEGINS_WITH' as const, value: prefix, caseSensitive: false },
                },
              })),
            },
          },
        },
        ...extra,
      ],
    },
  }
}

function dateRange(r: DateRangeYmd, name?: string): Ga4DateRange {
  return name ? { startDate: r.from, endDate: r.to, name } : { startDate: r.from, endDate: r.to }
}

const names = (...list: string[]) => list.map((name) => ({ name }))

export function buildKpiRequest(current: DateRangeYmd, previous: DateRangeYmd): Ga4ReportRequest {
  return {
    dateRanges: [dateRange(current, 'current'), dateRange(previous, 'previous')],
    metrics: names('activeUsers', 'sessions', 'screenPageViews', 'averageSessionDuration', 'engagementRate'),
    dimensionFilter: siteFilter(),
  }
}

export function buildEventsRequest(current: DateRangeYmd, previous: DateRangeYmd): Ga4ReportRequest {
  return {
    dateRanges: [dateRange(current, 'current'), dateRange(previous, 'previous')],
    dimensions: names('eventName'),
    metrics: names('eventCount', 'totalUsers'),
    dimensionFilter: siteFilter({
      filter: { fieldName: 'eventName', inListFilter: { values: [CLICK_EVENT, CHAT_EVENT, LEAD_EVENT] } },
    }),
  }
}

export function buildSeriesRequest(range: DateRangeYmd, granularity: Granularity): Ga4ReportRequest {
  const dim = granularity === 'hour' ? 'dateHour' : 'date'
  return {
    dateRanges: [dateRange(range)],
    dimensions: names(dim),
    metrics: names('activeUsers', 'sessions', 'screenPageViews'),
    dimensionFilter: siteFilter(),
    orderBys: [{ dimension: { dimensionName: dim } }],
    limit: 1000,
  }
}

export function buildPagesRequest(range: DateRangeYmd): Ga4ReportRequest {
  return {
    dateRanges: [dateRange(range)],
    dimensions: names('pagePath', 'pageTitle'),
    metrics: names('screenPageViews', 'activeUsers', 'userEngagementDuration'),
    dimensionFilter: siteFilter(),
    orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
    limit: 100,
  }
}

export function buildChannelsRequest(range: DateRangeYmd): Ga4ReportRequest {
  return {
    dateRanges: [dateRange(range)],
    dimensions: names('sessionDefaultChannelGroup'),
    metrics: names('activeUsers', 'sessions'),
    dimensionFilter: siteFilter(),
    orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
    limit: 25,
  }
}

export function buildDevicesRequest(range: DateRangeYmd): Ga4ReportRequest {
  return {
    dateRanges: [dateRange(range)],
    dimensions: names('deviceCategory'),
    metrics: names('activeUsers', 'sessions'),
    dimensionFilter: siteFilter(),
    orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
    limit: 10,
  }
}

export function buildGeoRequest(range: DateRangeYmd): Ga4ReportRequest {
  return {
    dateRanges: [dateRange(range)],
    dimensions: names('countryId', 'country', 'region', 'city'),
    metrics: names('activeUsers', 'sessions'),
    dimensionFilter: siteFilter(),
    orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
    limit: 250,
  }
}

export function buildClicksRequest(range: DateRangeYmd): Ga4ReportRequest {
  return {
    dateRanges: [dateRange(range)],
    dimensions: names(...CLICK_DIMENSIONS),
    metrics: names('eventCount', 'totalUsers'),
    dimensionFilter: siteFilter({
      filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: CLICK_EVENT } },
    }),
    orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
    limit: 200,
  }
}

/**
 * The seven core reports as GA4 batches (max 5 per batchRunReports). The
 * order is the contract `shapeGaSection` reads them back in. Clicks go in
 * their own call: they depend on the custom dimensions, and a problem
 * there must not take the whole dashboard down with it.
 */
export function buildGaBatches(
  current: DateRangeYmd,
  previous: DateRangeYmd,
  granularity: Granularity,
): [Ga4ReportRequest[], Ga4ReportRequest[]] {
  return [
    [
      buildKpiRequest(current, previous),
      buildEventsRequest(current, previous),
      buildSeriesRequest(current, granularity),
      buildPagesRequest(current),
      buildChannelsRequest(current),
    ],
    [buildDevicesRequest(current), buildGeoRequest(current)],
  ]
}

/** Active users in the last 30 minutes (the Realtime API's default window). */
export function buildRealtimeRequest(): Ga4ReportRequest {
  return { metrics: names('activeUsers') }
}

/** The visit events the activity timeline lists (everything else is noise there). */
export const HISTORY_EVENTS = ['session_start', 'page_view', CLICK_EVENT, CHAT_EVENT, LEAD_EVENT]
export const HISTORY_LIMIT = 300

/**
 * Per-minute activity of the last 30 minutes. The Realtime API allows at
 * most 4 dimensions per request and has neither custom event dimensions nor
 * hostName, so this is the coarse "what is happening now" view.
 */
export function buildLiveRequest(): Ga4ReportRequest {
  return {
    dimensions: names('minutesAgo', 'eventName', 'deviceCategory', 'city'),
    metrics: names('eventCount'),
    orderBys: [{ dimension: { dimensionName: 'minutesAgo' } }],
    limit: 250,
  }
}

/** Per-minute timeline of the period: who did what, where, on which page. */
export function buildHistoryRequest(range: DateRangeYmd): Ga4ReportRequest {
  return {
    dateRanges: [dateRange(range)],
    dimensions: names(
      'dateHourMinute',
      'eventName',
      'city',
      'deviceCategory',
      'pagePath',
      'customEvent:link_text',
      'customEvent:link_section',
      'customEvent:link_type',
    ),
    metrics: names('eventCount'),
    dimensionFilter: siteFilter({
      filter: { fieldName: 'eventName', inListFilter: { values: HISTORY_EVENTS } },
    }),
    orderBys: [{ dimension: { dimensionName: 'dateHourMinute' }, desc: true }],
    limit: HISTORY_LIMIT,
  }
}
