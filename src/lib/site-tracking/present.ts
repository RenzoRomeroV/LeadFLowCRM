import type { HotVisitor, TimelineEvent, VisitOrigin, VisitSession } from './types'

/** A session counts as "online now" while its last activity is this recent. */
export const ONLINE_WINDOW_MS = 2 * 60_000

export function isOnline(lastSeenAt: string, now: Date): boolean {
  return now.getTime() - new Date(lastSeenAt).getTime() <= ONLINE_WINDOW_MS
}

const SEARCH_ENGINES: [RegExp, string][] = [
  [/(^|\.)google\.[a-z.]+$/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)search\.yahoo\.com$/, 'Yahoo'],
  [/(^|\.)search\.brave\.com$/, 'Brave Search'],
  [/(^|\.)ecosia\.org$/, 'Ecosia'],
  [/(^|\.)yandex\.[a-z.]+$/, 'Yandex'],
]

const SOCIAL_NETWORKS: [RegExp, string][] = [
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'LinkedIn'],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'X'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'WhatsApp'],
  [/(^|\.)pinterest\.[a-z.]+$/, 'Pinterest'],
  [/(^|\.)reddit\.com$/, 'Reddit'],
]

/** Where a visit came from: a utm campaign, a search engine, a social network, another site, or direct. */
export function classifyOrigin(input: {
  referrer: string | null
  utmSource?: string | null
  utmCampaign?: string | null
}): VisitOrigin {
  const campaign = [input.utmSource, input.utmCampaign].filter((v): v is string => !!v)
  if (campaign.length > 0) return { kind: 'campaign', label: campaign.join(' · ') }
  if (!input.referrer) return { kind: 'direct', label: null }
  let host: string
  try {
    host = new URL(input.referrer).hostname.toLowerCase()
  } catch {
    return { kind: 'direct', label: null }
  }
  for (const [re, label] of SEARCH_ENGINES) if (re.test(host)) return { kind: 'search', label }
  for (const [re, label] of SOCIAL_NETWORKS) if (re.test(host)) return { kind: 'social', label }
  return { kind: 'referral', label: host.replace(/^www\./, '') }
}

export const SESSION_COLUMNS =
  'id, visitor_id, started_at, last_seen_at, duration_s, active_s, ip, city, region, country, device, browser, os, referrer, utm_source, utm_medium, utm_campaign, landing_path, pages_count, clicks_count, chat_opened, lead_id'

export interface SessionRow {
  id: string
  visitor_id: string
  started_at: string
  last_seen_at: string
  duration_s: number
  active_s: number
  ip: string | null
  city: string | null
  region: string | null
  country: string | null
  device: string | null
  browser: string | null
  os: string | null
  referrer: string | null
  utm_source: string | null
  utm_medium: string | null
  utm_campaign: string | null
  landing_path: string | null
  pages_count: number
  clicks_count: number
  chat_opened: boolean
  lead_id: string | null
}

export interface VisitorRow {
  id: string
  sessions_count: number
  lead_id: string | null
  name: string | null
}

export interface LeadRow {
  id: string
  name: string
  contact_id: string | null
}

export function shapeSession(
  row: SessionRow,
  visitor: VisitorRow | undefined,
  leads: Map<string, LeadRow>,
  now: Date,
): VisitSession {
  const leadId = visitor?.lead_id ?? row.lead_id
  const leadRow = leadId ? leads.get(leadId) : undefined
  const lead = leadId
    ? { id: leadId, name: leadRow?.name ?? visitor?.name ?? '—', contactId: leadRow?.contact_id ?? null }
    : null
  return {
    id: row.id,
    visitorId: row.visitor_id,
    startedAt: row.started_at,
    lastSeenAt: row.last_seen_at,
    durationS: row.duration_s,
    activeS: row.active_s,
    ip: row.ip,
    city: row.city,
    region: row.region,
    country: row.country,
    device: row.device,
    browser: row.browser,
    os: row.os,
    origin: classifyOrigin({ referrer: row.referrer, utmSource: row.utm_source, utmCampaign: row.utm_campaign }),
    landingPath: row.landing_path,
    pagesCount: row.pages_count,
    clicksCount: row.clicks_count,
    chatOpened: row.chat_opened,
    online: isOnline(row.last_seen_at, now),
    visitorSessions: Math.max(1, visitor?.sessions_count ?? 1),
    lead,
  }
}

export interface HotVisitorRow {
  id: string
  sessions_count: number
  lead_id: string | null
  last_seen_at: string
}

export interface HotSessionRow {
  id: string
  visitor_id: string
  started_at: string
  chat_opened: boolean
  city: string | null
  country: string | null
  device: string | null
  browser: string | null
  os: string | null
}

/**
 * "Visitantes calientes": came back (≥ 2 sessions) or opened the bot,
 * and never left their details. Newest activity first.
 */
export function pickHotVisitors(visitors: HotVisitorRow[], sessions: HotSessionRow[], limit: number): HotVisitor[] {
  const byVisitor = new Map<string, HotSessionRow[]>()
  for (const s of sessions) {
    const list = byVisitor.get(s.visitor_id) ?? []
    list.push(s)
    byVisitor.set(s.visitor_id, list)
  }
  const seen = new Set<string>()
  const out: HotVisitor[] = []
  for (const v of visitors) {
    if (seen.has(v.id) || v.lead_id) continue
    seen.add(v.id)
    const own = (byVisitor.get(v.id) ?? []).sort((a, b) => b.started_at.localeCompare(a.started_at))
    const chatOpened = own.some((s) => s.chat_opened)
    if (v.sessions_count < 2 && !chatOpened) continue
    const last = own[0]
    out.push({
      visitorId: v.id,
      sessions: Math.max(1, v.sessions_count),
      chatOpened,
      lastSeenAt: v.last_seen_at,
      lastSessionId: last?.id ?? null,
      city: last?.city ?? null,
      country: last?.country ?? null,
      device: last?.device ?? null,
      browser: last?.browser ?? null,
      os: last?.os ?? null,
    })
  }
  return out.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)).slice(0, limit)
}

export const EVENT_COLUMNS = 'id, ts, type, path, title, link_text, link_section, link_url, link_type'

export interface EventRow {
  id: number
  ts: string
  type: string
  path: string | null
  title: string | null
  link_text: string | null
  link_section: string | null
  link_url: string | null
  link_type: string | null
}

export function shapeTimelineEvent(row: EventRow): TimelineEvent {
  return {
    id: Number(row.id),
    ts: row.ts,
    type: row.type as TimelineEvent['type'],
    path: row.path,
    title: row.title,
    linkText: row.link_text,
    linkSection: row.link_section,
    linkUrl: row.link_url,
    linkType: row.link_type,
  }
}
