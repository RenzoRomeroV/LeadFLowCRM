/** Shared by the visitors API and the module UI (no server-only imports). */

export type OriginKind = 'direct' | 'search' | 'social' | 'referral' | 'campaign'

export interface VisitOrigin {
  kind: OriginKind
  /** "Google", "Facebook", "blog.example.com", "facebook · navidad"; null for direct. */
  label: string | null
}

export interface VisitorLead {
  id: string
  name: string
  contactId: string | null
}

export interface VisitSession {
  id: string
  visitorId: string
  startedAt: string
  lastSeenAt: string
  durationS: number
  activeS: number
  ip: string | null
  city: string | null
  region: string | null
  country: string | null
  device: string | null
  browser: string | null
  os: string | null
  origin: VisitOrigin
  landingPath: string | null
  pagesCount: number
  clicksCount: number
  chatOpened: boolean
  /** Activity in the last 2 minutes. */
  online: boolean
  /** All sessions this visitor ever had (kept beyond the 90-day log). */
  visitorSessions: number
  lead: VisitorLead | null
}

export interface VisitorsKpis {
  onlineNow: number
  visitors: number
  sessions: number
  avgDurationS: number
  /** Share of unique visitors who opened the bot, 0..1; null without visitors. */
  chatRate: number | null
}

export interface HotVisitor {
  visitorId: string
  sessions: number
  chatOpened: boolean
  lastSeenAt: string
  lastSessionId: string | null
  city: string | null
  country: string | null
  device: string | null
  browser: string | null
  os: string | null
}

export interface VisitorsReport {
  generatedAt: string
  range: { from: string; to: string; days: number }
  kpis: VisitorsKpis
  sessions: { page: number; pageSize: number; total: number; rows: VisitSession[] }
  hot: HotVisitor[]
}

export interface TimelineEvent {
  id: number
  ts: string
  type: 'page_view' | 'click' | 'chat_open' | 'heartbeat' | 'leave' | 'lead'
  path: string | null
  title: string | null
  linkText: string | null
  linkSection: string | null
  linkUrl: string | null
  linkType: string | null
}

export interface SessionTimeline {
  session: VisitSession
  events: TimelineEvent[]
  truncated: boolean
}
