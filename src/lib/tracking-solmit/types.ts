import type { Change } from '@/lib/dashboard/overview'

/** Inclusive calendar range in America/Lima, `YYYY-MM-DD`. */
export interface DateRangeYmd {
  from: string
  to: string
}

export interface ResolvedRange extends DateRangeYmd {
  days: number
}

export type Granularity = 'day' | 'hour'

export interface Delta {
  current: number
  previous: number
  change: Change
}

export interface GaKpis {
  visitors: Delta
  sessions: Delta
  pageViews: Delta
  /** Seconds. */
  avgSessionDuration: Delta
  /** 0..1 */
  engagementRate: Delta
}

export interface GaEvents {
  clicks: Delta
  /** Users who fired click_link in the current period. */
  clickUsers: number
  chats: Delta
  /** Users who fired start_chat in the current period. */
  chatUsers: number
  generateLead: Delta
}

export interface SeriesPoint {
  /** `YYYY-MM-DD` (day) or `YYYY-MM-DDTHH` (hour), Lima time. */
  key: string
  visitors: number
  sessions: number
  pageViews: number
}

export interface PageRow {
  path: string
  title: string
  views: number
  users: number
  avgEngagementSeconds: number
}

export interface ShareRow {
  /** null = GA's "(not set)". */
  name: string | null
  users: number
  sessions: number
}

export interface GeoRow {
  countryId: string | null
  country: string | null
  region: string | null
  city: string | null
  users: number
}

export interface MapPoint {
  id: string
  kind: 'country' | 'region'
  /** Country id for kind=country, Peru region key for kind=region. */
  code: string
  label: string
  lat: number
  lng: number
  users: number
}

export interface GeoSummary {
  points: MapPoint[]
  countries: { countryId: string | null; country: string | null; users: number }[]
  cities: GeoRow[]
  /** Users whose location could not be placed on the map. */
  unmappedUsers: number
}

export interface GaSection {
  kpis: GaKpis
  events: GaEvents
  series: SeriesPoint[]
  pages: PageRow[]
  channels: ShareRow[]
  devices: ShareRow[]
  geo: GeoSummary
}

export interface ClickRow {
  section: string | null
  text: string | null
  type: string | null
  url: string | null
  clicks: number
  users: number
}

export interface ClicksSection {
  total: number
  bySection: { section: string | null; clicks: number }[]
  links: ClickRow[]
}

export interface BotLeadDeal {
  status: 'open' | 'won' | 'lost' | string
  stageName: string | null
  stageColor: string | null
  pipelineName: string | null
}

export interface BotLead {
  id: string
  name: string
  createdAt: string
  aiProblem: string | null
  wantsMeeting: boolean
  contactId: string | null
  deal: BotLeadDeal | null
}

export interface CrmSection {
  leads: BotLead[]
  count: number
  previousCount: number
  /** Leads whose contact has at least one deal. */
  withDeal: number
  /** Leads whose contact has a won deal. */
  won: number
}

export type FunnelKey = 'visitors' | 'clicked' | 'openedBot' | 'leads' | 'withDeal' | 'won'

export interface FunnelStep {
  key: FunnelKey
  /** null when its data source failed. */
  value: number | null
}

export type SectionKey = 'ga' | 'clicks' | 'realtime' | 'crm' | 'history'

export interface SectionFailure {
  section: SectionKey
  code: string
}

export interface TrackingReport {
  range: ResolvedRange
  previous: ResolvedRange
  granularity: Granularity
  generatedAt: string
  ga: GaSection | null
  clicks: ClicksSection | null
  realtime: { activeUsers: number } | null
  crm: CrmSection | null
  /** Per-minute timeline of the period (GA4 dateHourMinute). null when not fetched or failed. */
  history: HistorySection | null
  summary: {
    botLeads: Delta | null
    /** Bot leads / visitors. null when either side is unknown. */
    conversion: { current: number | null; previous: number | null; change: Change } | null
  }
  funnel: FunnelStep[]
  failed: SectionFailure[]
}

/** One minute of one kind of event in the GA4 Realtime window (last 30 min). */
export interface LiveRow {
  minutesAgo: number
  /** `HH:MM`, Lima wall clock. */
  time: string
  event: string
  device: string | null
  city: string | null
  count: number
}

export interface LiveActivity {
  generatedAt: string
  rows: LiveRow[]
}

export interface HistoryEvent {
  /** `YYYY-MM-DDTHH:MM`, Lima wall clock (GA4 property time zone). */
  key: string
  /** `HH:MM` */
  time: string
  event: string
  city: string | null
  device: string | null
  /** URL path of the page, e.g. `/` or `/academia`. */
  pagePath: string | null
  linkText: string | null
  linkSection: string | null
  linkType: string | null
  count: number
}

export interface HistoryDay {
  /** `YYYY-MM-DD` */
  day: string
  events: HistoryEvent[]
}

export interface HistorySection {
  /** Newest day first, newest minute first inside each day. */
  days: HistoryDay[]
  total: number
  /** GA returned more rows than the request limit. */
  truncated: boolean
}
