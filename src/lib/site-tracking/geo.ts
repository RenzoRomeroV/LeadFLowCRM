import type { SupabaseClient } from '@supabase/supabase-js'

import { isPublicIp } from './ip'
import { cleanText } from './payload'

/**
 * City/region/country of a visitor IP via ipinfo.io, cached in
 * `site_ip_geo` for 30 days. Best effort: a 3 s timeout, an optional
 * `IPINFO_TOKEN` (the free tier works without one, with a lower daily
 * quota), and it never throws — a visit without a place is still a visit.
 * After a failed lookup the IP is left alone for 10 minutes so a burst of
 * beacons from one visitor can't hammer ipinfo (per process, in memory).
 */

export interface GeoInfo {
  city: string | null
  region: string | null
  country: string | null
}

export const GEO_TTL_MS = 30 * 86_400_000
export const GEO_TIMEOUT_MS = 3_000
export const GEO_FAILURE_BACKOFF_MS = 10 * 60_000
const MAX_PLACE_LEN = 100
const MAX_BACKOFF_ENTRIES = 5_000

const failedUntil = new Map<string, number>()

export function __resetGeoForTests() {
  failedUntil.clear()
}

export interface GeoOptions {
  fetchImpl?: typeof fetch
  token?: string
  now?: Date
}

export function parseIpinfo(json: unknown): GeoInfo {
  const empty: GeoInfo = { city: null, region: null, country: null }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return empty
  const r = json as Record<string, unknown>
  if (r.bogon === true) return empty
  return {
    city: cleanText(r.city, MAX_PLACE_LEN),
    region: cleanText(r.region, MAX_PLACE_LEN),
    country: cleanText(r.country, MAX_PLACE_LEN),
  }
}

function markFailed(ip: string, nowMs: number) {
  if (failedUntil.size >= MAX_BACKOFF_ENTRIES) {
    for (const [k, until] of failedUntil) if (until <= nowMs) failedUntil.delete(k)
    if (failedUntil.size >= MAX_BACKOFF_ENTRIES) failedUntil.clear()
  }
  failedUntil.set(ip, nowMs + GEO_FAILURE_BACKOFF_MS)
}

async function readCache(db: SupabaseClient, ip: string, nowMs: number): Promise<GeoInfo | null> {
  try {
    const { data, error } = await db
      .from('site_ip_geo')
      .select('city, region, country, looked_up_at')
      .eq('ip', ip)
      .maybeSingle()
    if (error || !data) return null
    const row = data as GeoInfo & { looked_up_at: string }
    if (nowMs - new Date(row.looked_up_at).getTime() > GEO_TTL_MS) return null
    return { city: row.city, region: row.region, country: row.country }
  } catch {
    return null
  }
}

/** Cached or fresh place of `ip`, or null when unknown (never throws). */
export async function lookupGeo(db: SupabaseClient, ip: string, opts: GeoOptions = {}): Promise<GeoInfo | null> {
  const now = opts.now ?? new Date()
  const nowMs = now.getTime()
  if (!isPublicIp(ip)) return null

  const cached = await readCache(db, ip, nowMs)
  if (cached) return cached

  const until = failedUntil.get(ip)
  if (until && until > nowMs) return null

  const fetchImpl = opts.fetchImpl ?? fetch
  const token = opts.token ?? process.env.IPINFO_TOKEN
  let geo: GeoInfo
  try {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetchImpl(`https://ipinfo.io/${encodeURIComponent(ip)}/json`, {
      headers,
      signal: AbortSignal.timeout(GEO_TIMEOUT_MS),
      cache: 'no-store',
    })
    if (!res.ok) throw new Error(`ipinfo HTTP ${res.status}`)
    geo = parseIpinfo(await res.json())
  } catch (err) {
    markFailed(ip, nowMs)
    console.warn('[site-tracking] geo lookup failed:', err instanceof Error ? err.message : err)
    return null
  }

  try {
    await db.from('site_ip_geo').upsert({ ip, ...geo, looked_up_at: now.toISOString() })
  } catch {
    // The cache is an optimisation; the lookup itself succeeded.
  }
  return geo
}

/** Look up `ip` and write the place on the session if it has none yet. Never throws. */
export async function applySessionGeo(
  db: SupabaseClient,
  sessionId: string,
  ip: string,
  opts: GeoOptions = {},
): Promise<void> {
  try {
    const geo = await lookupGeo(db, ip, opts)
    if (!geo || (!geo.city && !geo.region && !geo.country)) return
    const { error } = await db.from('site_sessions').update(geo).eq('id', sessionId).is('city', null)
    if (error) console.warn('[site-tracking] could not save session place:', error.message)
  } catch (err) {
    console.warn('[site-tracking] geo step failed:', err instanceof Error ? err.message : err)
  }
}
