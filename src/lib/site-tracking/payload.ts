/**
 * The web → CRM contract of POST /api/public/site-events
 * (docs/superpowers/specs/2026-11-30-tracking-solmit-etapa2-design.md).
 *
 * Everything here is untrusted input from an anonymous browser: unknown
 * event types and out-of-range timestamps are dropped, every string is
 * cleaned and capped, and only known link types survive. Never a form
 * value — the contract has no field for one.
 */

export const PAYLOAD_VERSION = 1
export const MAX_BODY_BYTES = 32 * 1024
export const MAX_EVENTS = 50
/** An event's `ts` must be within this distance of the server clock. */
export const MAX_TS_DRIFT_MS = 86_400_000
/** Above this, the client clock is treated as wrong and the batch is shifted. */
export const CLOCK_SKEW_TOLERANCE_MS = 2 * 60_000
/** Upper bound for one event's `active_ms` (heartbeats are every 15 s). */
export const MAX_ACTIVE_MS = 120_000

export const EVENT_TYPES = ['page_view', 'click', 'chat_open', 'heartbeat', 'leave', 'lead'] as const
export type SiteEventType = (typeof EVENT_TYPES)[number]

export const LINK_TYPES = ['subpagina', 'interno', 'externo', 'whatsapp', 'email', 'telefono', 'boton'] as const
export type SiteLinkType = (typeof LINK_TYPES)[number]

const MAX_PATH = 300
const MAX_TITLE = 200
const MAX_LINK_TEXT = 200
const MAX_LINK_SECTION = 200
const MAX_URL = 500
const MAX_UTM = 100
const MAX_CLIENT_IP = 64

export interface SiteEvent {
  type: SiteEventType
  /** Unix ms. */
  ts: number
  path: string | null
  title: string | null
  linkText: string | null
  linkSection: string | null
  linkUrl: string | null
  linkType: SiteLinkType | null
  activeMs: number
}

export interface SitePayload {
  visitorId: string
  sessionId: string
  clientIp: string | null
  referrer: string | null
  utm: { source: string | null; medium: string | null; campaign: string | null }
  events: SiteEvent[]
}

export type PayloadError =
  | 'too_large'
  | 'invalid_json'
  | 'invalid_body'
  | 'invalid_version'
  | 'invalid_ids'
  | 'invalid_events'

export type PayloadResult = { ok: true; payload: SitePayload } | { ok: false; error: PayloadError }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g

/** Strip control characters, collapse whitespace, trim, cap; '' → null. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const cleaned = value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
  return cleaned || null
}

function cleanPath(value: unknown): string | null {
  const text = cleanText(value, 2 * MAX_PATH)
  if (!text) return null
  return text.split(/[?#]/, 1)[0].slice(0, MAX_PATH) || null
}

/** Origin + path of an http(s) URL, without query or hash. */
function cleanReferrer(value: unknown): string | null {
  const text = cleanText(value, 4 * MAX_URL)
  if (!text) return null
  try {
    const url = new URL(text)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return `${url.origin}${url.pathname}`.slice(0, MAX_URL)
  } catch {
    return null
  }
}

function cleanEvent(raw: unknown, nowMs: number): SiteEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.type !== 'string' || !(EVENT_TYPES as readonly string[]).includes(r.type)) return null
  if (typeof r.ts !== 'number' || !Number.isFinite(r.ts)) return null
  const ts = Math.round(r.ts)
  if (Math.abs(ts - nowMs) > MAX_TS_DRIFT_MS) return null

  const linkType =
    typeof r.link_type === 'string' && (LINK_TYPES as readonly string[]).includes(r.link_type)
      ? (r.link_type as SiteLinkType)
      : null
  const activeMs =
    typeof r.active_ms === 'number' && Number.isFinite(r.active_ms)
      ? Math.min(MAX_ACTIVE_MS, Math.max(0, Math.round(r.active_ms)))
      : 0

  return {
    type: r.type as SiteEventType,
    ts,
    path: cleanPath(r.path),
    title: cleanText(r.title, MAX_TITLE),
    linkText: cleanText(r.link_text, MAX_LINK_TEXT),
    linkSection: cleanText(r.link_section, MAX_LINK_SECTION),
    linkUrl: cleanText(r.link_url, MAX_URL),
    linkType,
    activeMs,
  }
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

/** Parse + validate the raw request body (text/plain or application/json). */
export function parseSitePayload(text: string, nowMs: number): PayloadResult {
  if (byteLength(text) > MAX_BODY_BYTES) return { ok: false, error: 'too_large' }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'invalid_json' }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'invalid_body' }
  const r = raw as Record<string, unknown>

  if (r.v !== PAYLOAD_VERSION) return { ok: false, error: 'invalid_version' }
  if (!isUuid(r.visitor_id) || !isUuid(r.session_id)) return { ok: false, error: 'invalid_ids' }
  if (!Array.isArray(r.events)) return { ok: false, error: 'invalid_events' }

  const events: SiteEvent[] = []
  for (const item of r.events.slice(0, MAX_EVENTS)) {
    const e = cleanEvent(item, nowMs)
    if (e) events.push(e)
  }

  const utm = r.utm && typeof r.utm === 'object' && !Array.isArray(r.utm) ? (r.utm as Record<string, unknown>) : {}

  return {
    ok: true,
    payload: {
      visitorId: r.visitor_id.toLowerCase(),
      sessionId: r.session_id.toLowerCase(),
      clientIp: cleanText(r.client_ip, MAX_CLIENT_IP),
      referrer: cleanReferrer(r.referrer),
      utm: {
        source: cleanText(utm.source, MAX_UTM),
        medium: cleanText(utm.medium, MAX_UTM),
        campaign: cleanText(utm.campaign, MAX_UTM),
      },
      events,
    },
  }
}

/**
 * Sort by time and correct a wrong client clock: when the batch's newest
 * event is more than 2 minutes away from the server clock, the whole batch
 * is shifted so that event lands on "now" (a beacon is sent right after
 * its newest event). Nothing is ever left in the future.
 */
export function normalizeEventTimes(events: SiteEvent[], nowMs: number): SiteEvent[] {
  if (events.length === 0) return []
  const sorted = [...events].sort((a, b) => a.ts - b.ts)
  const newest = sorted[sorted.length - 1].ts
  const skew = nowMs - newest
  const shift = Math.abs(skew) > CLOCK_SKEW_TOLERANCE_MS ? skew : 0
  return sorted.map((e) => ({ ...e, ts: Math.min(nowMs, e.ts + shift) }))
}

export interface BatchSummary {
  firstTs: number
  lastTs: number
  pages: number
  clicks: number
  chat: boolean
  /** Seconds of visible-tab time, from heartbeats' `active_ms`. */
  activeS: number
  /** Path of the batch's first page view. */
  landingPath: string | null
  /** Events kept as rows (heartbeats only feed the counters). */
  stored: SiteEvent[]
}

/** Counters of one (time-sorted, non-empty) batch. */
export function summarizeBatch(events: SiteEvent[]): BatchSummary {
  let pages = 0
  let clicks = 0
  let chat = false
  let activeMs = 0
  let landingPath: string | null = null
  const stored: SiteEvent[] = []
  for (const e of events) {
    if (e.type === 'heartbeat') {
      activeMs += e.activeMs
      continue
    }
    stored.push(e)
    if (e.type === 'page_view') {
      pages++
      if (landingPath === null) landingPath = e.path
    } else if (e.type === 'click') clicks++
    else if (e.type === 'chat_open') chat = true
  }
  return {
    firstTs: events[0].ts,
    lastTs: events[events.length - 1].ts,
    pages,
    clicks,
    chat,
    activeS: Math.round(activeMs / 1000),
    landingPath,
    stored,
  }
}
