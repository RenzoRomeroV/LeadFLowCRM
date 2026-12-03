import type { SupabaseClient } from '@supabase/supabase-js'

import { rangeToUtcBounds } from '@/lib/tracking-solmit/range'
import type { ResolvedRange } from '@/lib/tracking-solmit/types'

import {
  EVENT_COLUMNS,
  ONLINE_WINDOW_MS,
  SESSION_COLUMNS,
  pickHotVisitors,
  shapeSession,
  shapeTimelineEvent,
  type EventRow,
  type HotSessionRow,
  type HotVisitorRow,
  type LeadRow,
  type SessionRow,
  type VisitorRow,
} from './present'
import type { SessionTimeline, VisitorsReport, VisitSession } from './types'

/**
 * Read side of the site-visit log for the Tracking Solmit module. Uses the
 * service-role client (the site_* tables have no browser policy), so every
 * query is scoped to `accountId` here — callers must have passed the
 * module's Leads Web gate first.
 */

export const SESSIONS_PAGE_SIZE = 25
const HOT_LIMIT = 12
const HOT_CANDIDATES = 200
const MAX_TIMELINE_EVENTS = 500
const HOT_SESSION_COLUMNS = 'id, visitor_id, started_at, chat_opened, city, country, device, browser, os'

function check<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  return (res.data ?? ([] as unknown)) as T
}

async function loadVisitorsAndLeads(
  db: SupabaseClient,
  accountId: string,
  rows: SessionRow[],
): Promise<{ visitors: Map<string, VisitorRow>; leads: Map<string, LeadRow> }> {
  const visitorIds = [...new Set(rows.map((r) => r.visitor_id))]
  const visitors = new Map<string, VisitorRow>()
  if (visitorIds.length > 0) {
    const data = check<VisitorRow[]>(
      await db.from('site_visitors').select('id, sessions_count, lead_id, name').eq('account_id', accountId).in('id', visitorIds),
      'site_visitors',
    )
    for (const v of data) visitors.set(v.id, v)
  }

  const leadIds = [
    ...new Set(
      rows.map((r) => visitors.get(r.visitor_id)?.lead_id ?? r.lead_id).filter((id): id is string => !!id),
    ),
  ]
  const leads = new Map<string, LeadRow>()
  if (leadIds.length > 0) {
    const data = check<LeadRow[]>(
      await db.from('landing_leads').select('id, name, contact_id').eq('account_id', accountId).in('id', leadIds),
      'landing_leads',
    )
    for (const l of data) leads.set(l.id, l)
  }
  return { visitors, leads }
}

async function loadHotVisitors(
  db: SupabaseClient,
  accountId: string,
  startIso: string,
  endIso: string,
): Promise<VisitorsReport['hot']> {
  const [returning, chatted] = await Promise.all([
    db
      .from('site_visitors')
      .select('id, sessions_count, lead_id, last_seen_at')
      .eq('account_id', accountId)
      .is('lead_id', null)
      .gte('sessions_count', 2)
      .gte('last_seen_at', startIso)
      .lt('last_seen_at', endIso)
      .order('last_seen_at', { ascending: false })
      .limit(HOT_CANDIDATES),
    db
      .from('site_sessions')
      .select('visitor_id')
      .eq('account_id', accountId)
      .eq('chat_opened', true)
      .gte('started_at', startIso)
      .lt('started_at', endIso)
      .order('started_at', { ascending: false })
      .limit(HOT_CANDIDATES),
  ])
  const returningRows = check<HotVisitorRow[]>(returning, 'hot visitors')
  const chatVisitorIds = [...new Set(check<{ visitor_id: string }[]>(chatted, 'chat sessions').map((r) => r.visitor_id))]

  const known = new Set(returningRows.map((v) => v.id))
  const missing = chatVisitorIds.filter((id) => !known.has(id))
  let chatRows: HotVisitorRow[] = []
  if (missing.length > 0) {
    chatRows = check<HotVisitorRow[]>(
      await db
        .from('site_visitors')
        .select('id, sessions_count, lead_id, last_seen_at')
        .eq('account_id', accountId)
        .is('lead_id', null)
        .in('id', missing),
      'chat visitors',
    )
  }

  const candidates = [...returningRows, ...chatRows]
    .sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at))
    .slice(0, HOT_LIMIT * 2)
  if (candidates.length === 0) return []

  const sessions = check<HotSessionRow[]>(
    await db
      .from('site_sessions')
      .select(HOT_SESSION_COLUMNS)
      .eq('account_id', accountId)
      .in(
        'visitor_id',
        candidates.map((c) => c.id),
      )
      .order('started_at', { ascending: false })
      .limit(500),
    'hot visitor sessions',
  )
  return pickHotVisitors(candidates, sessions, HOT_LIMIT)
}

export async function getVisitorsReport(
  db: SupabaseClient,
  { accountId, range, page, now = new Date() }: { accountId: string; range: ResolvedRange; page: number; now?: Date },
): Promise<VisitorsReport> {
  const { startIso, endIso } = rangeToUtcBounds(range)
  const offset = (page - 1) * SESSIONS_PAGE_SIZE

  const [stats, online, list, hot] = await Promise.all([
    db.rpc('site_tracking_stats', { p_account_id: accountId, p_from: startIso, p_to: endIso }),
    db
      .from('site_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
      .gte('last_seen_at', new Date(now.getTime() - ONLINE_WINDOW_MS).toISOString()),
    db
      .from('site_sessions')
      .select(SESSION_COLUMNS, { count: 'exact' })
      .eq('account_id', accountId)
      .gte('started_at', startIso)
      .lt('started_at', endIso)
      .order('started_at', { ascending: false })
      .range(offset, offset + SESSIONS_PAGE_SIZE - 1),
    loadHotVisitors(db, accountId, startIso, endIso),
  ])

  if (stats.error) throw new Error(`site_tracking_stats: ${stats.error.message}`)
  if (online.error) throw new Error(`online sessions: ${online.error.message}`)
  if (list.error) throw new Error(`site_sessions: ${list.error.message}`)

  const s = (stats.data ?? {}) as { sessions?: number; visitors?: number; avg_duration_s?: number; chat_visitors?: number }
  const visitors = Number(s.visitors) || 0
  const rows = (list.data ?? []) as unknown as SessionRow[]
  const { visitors: visitorMap, leads } = await loadVisitorsAndLeads(db, accountId, rows)

  return {
    generatedAt: now.toISOString(),
    range: { from: range.from, to: range.to, days: range.days },
    kpis: {
      onlineNow: online.count ?? 0,
      visitors,
      sessions: Number(s.sessions) || 0,
      avgDurationS: Number(s.avg_duration_s) || 0,
      chatRate: visitors > 0 ? (Number(s.chat_visitors) || 0) / visitors : null,
    },
    sessions: {
      page,
      pageSize: SESSIONS_PAGE_SIZE,
      total: list.count ?? rows.length,
      rows: rows.map((r) => shapeSession(r, visitorMap.get(r.visitor_id), leads, now)),
    },
    hot,
  }
}

/** One session with its second-by-second events, or null when it isn't this account's. */
export async function getSessionTimeline(
  db: SupabaseClient,
  { accountId, sessionId, now = new Date() }: { accountId: string; sessionId: string; now?: Date },
): Promise<SessionTimeline | null> {
  const sessionRes = await db
    .from('site_sessions')
    .select(SESSION_COLUMNS)
    .eq('account_id', accountId)
    .eq('id', sessionId)
    .maybeSingle()
  if (sessionRes.error) throw new Error(`site_sessions: ${sessionRes.error.message}`)
  if (!sessionRes.data) return null
  const row = sessionRes.data as unknown as SessionRow

  const [eventsRes, related] = await Promise.all([
    db
      .from('site_events')
      .select(EVENT_COLUMNS)
      .eq('account_id', accountId)
      .eq('session_id', sessionId)
      .order('ts', { ascending: true })
      .order('id', { ascending: true })
      .limit(MAX_TIMELINE_EVENTS + 1),
    loadVisitorsAndLeads(db, accountId, [row]),
  ])
  const events = check<EventRow[]>(eventsRes, 'site_events')

  const session: VisitSession = shapeSession(row, related.visitors.get(row.visitor_id), related.leads, now)
  return {
    session,
    events: events.slice(0, MAX_TIMELINE_EVENTS).map(shapeTimelineEvent),
    truncated: events.length > MAX_TIMELINE_EVENTS,
  }
}
