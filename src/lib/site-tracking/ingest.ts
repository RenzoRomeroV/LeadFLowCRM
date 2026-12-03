import type { SupabaseClient } from '@supabase/supabase-js'

import { findLeadsWebAccount } from '@/lib/leads-web/account'

import { selectVisitorIp } from './ip'
import { normalizeEventTimes, summarizeBatch, type SitePayload } from './payload'
import { isBotUserAgent, parseUserAgent } from './user-agent'

/**
 * Store one validated batch from the site: visitor + session upsert,
 * counters and the events, all in one `site_track_ingest` call so
 * concurrent beacons of the same session (a click and the page's
 * `leave` fire together) never lose a count.
 */

export interface IngestInput {
  accountId: string
  payload: SitePayload
  /** What `getClientIp` saw — usually the private proxy address. */
  serverIp: string | null
  userAgent: string | null
  /** Host of the request's Origin; a referrer from the site itself is not an origin. */
  originHost: string | null
  now: Date
}

export interface IngestArgs {
  p_account_id: string
  p_visitor_id: string
  p_session_id: string
  p_first_ts: string
  p_last_ts: string
  p_pages: number
  p_clicks: number
  p_chat: boolean
  p_active_s: number
  p_meta: {
    ip: string | null
    ip_source: 'server' | 'client' | null
    device: string
    browser: string
    os: string
    referrer: string | null
    utm_source: string | null
    utm_medium: string | null
    utm_campaign: string | null
    landing_path: string | null
  }
  p_events: {
    ts: string
    type: string
    path: string | null
    title: string | null
    link_text: string | null
    link_section: string | null
    link_url: string | null
    link_type: string | null
  }[]
}

export type IngestResult =
  | { stored: true; newSession: boolean; needsGeo: boolean; ip: string | null }
  | { stored: false; reason: 'empty' | 'bot' | 'conflict' }

function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '')
}

function externalReferrer(referrer: string | null, originHost: string | null): string | null {
  if (!referrer) return null
  try {
    const host = new URL(referrer).hostname
    if (originHost && bareHost(host) === bareHost(originHost)) return null
    return referrer
  } catch {
    return null
  }
}

export function buildIngestArgs(input: IngestInput): IngestArgs | null {
  const events = normalizeEventTimes(input.payload.events, input.now.getTime())
  if (events.length === 0) return null
  const summary = summarizeBatch(events)
  const ip = selectVisitorIp(input.serverIp, input.payload.clientIp)
  const ua = parseUserAgent(input.userAgent)
  const { utm } = input.payload

  return {
    p_account_id: input.accountId,
    p_visitor_id: input.payload.visitorId,
    p_session_id: input.payload.sessionId,
    p_first_ts: new Date(summary.firstTs).toISOString(),
    p_last_ts: new Date(summary.lastTs).toISOString(),
    p_pages: summary.pages,
    p_clicks: summary.clicks,
    p_chat: summary.chat,
    p_active_s: summary.activeS,
    p_meta: {
      ip: ip?.ip ?? null,
      ip_source: ip?.source ?? null,
      device: ua.device,
      browser: ua.browser,
      os: ua.os,
      referrer: externalReferrer(input.payload.referrer, input.originHost),
      utm_source: utm.source,
      utm_medium: utm.medium,
      utm_campaign: utm.campaign,
      landing_path: summary.landingPath,
    },
    p_events: summary.stored.map((e) => ({
      ts: new Date(e.ts).toISOString(),
      type: e.type,
      path: e.path,
      title: e.title,
      link_text: e.linkText,
      link_section: e.linkSection,
      link_url: e.linkUrl,
      link_type: e.linkType,
    })),
  }
}

/** Throws only on a database error. */
export async function ingestSiteEvents(db: SupabaseClient, input: IngestInput): Promise<IngestResult> {
  if (isBotUserAgent(input.userAgent)) return { stored: false, reason: 'bot' }
  const args = buildIngestArgs(input)
  if (!args) return { stored: false, reason: 'empty' }

  const { data, error } = await db.rpc('site_track_ingest', args)
  if (error) throw new Error(`site_track_ingest failed: ${(error as { message?: string }).message ?? 'unknown'}`)

  const res = (data ?? {}) as { ok?: boolean; new_session?: boolean; needs_geo?: boolean; ip?: string | null }
  if (!res.ok) return { stored: false, reason: 'conflict' }
  return { stored: true, newSession: !!res.new_session, needsGeo: !!res.needs_geo, ip: res.ip ?? null }
}

// The owning account (the Leads Web one) changes almost never; one lookup
// per beacon would double the database work of every heartbeat.
const ACCOUNT_TTL_MS = 5 * 60_000
let accountCache: { id: string; expiresAt: number } | null = null

export function __resetIngestForTests() {
  accountCache = null
}

/** The Leads Web account, cached 5 minutes; null when none is configured. Throws on a lookup error. */
export async function getTrackingAccountId(db: SupabaseClient, now: Date = new Date()): Promise<string | null> {
  if (accountCache && accountCache.expiresAt > now.getTime()) return accountCache.id
  const { data, error } = await findLeadsWebAccount(db)
  if (error) throw new Error(`leads web account lookup failed: ${error.message}`)
  if (!data) return null
  accountCache = { id: data.id as string, expiresAt: now.getTime() + ACCOUNT_TTL_MS }
  return accountCache.id
}
