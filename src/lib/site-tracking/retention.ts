import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Retention of the per-visit log: site_events and site_sessions older
 * than 90 days are deleted (site_visitors is kept — "volvió N veces"
 * stays true). Called from the automations cron, which fires every
 * minute; this throttles itself to once an hour per process and deletes
 * at most one batch per run, so it is safe at any cron frequency. When
 * a run deletes a full batch (a backlog), the next tick runs again.
 */

export const RETENTION_DAYS = 90
export const PURGE_BATCH = 5000
const PURGE_EVERY_MS = 60 * 60_000
const DAY_MS = 86_400_000

let nextRunAt = 0

export function __resetRetentionForTests() {
  nextRunAt = 0
}

export type PurgeResult =
  | { ran: false }
  | { ran: true; events: number; sessions: number }
  | { ran: true; error: string }

export async function purgeOldSiteTracking(db: SupabaseClient, now: Date = new Date()): Promise<PurgeResult> {
  const nowMs = now.getTime()
  if (nowMs < nextRunAt) return { ran: false }
  nextRunAt = nowMs + PURGE_EVERY_MS

  try {
    const { data, error } = await db.rpc('site_tracking_purge', {
      p_before: new Date(nowMs - RETENTION_DAYS * DAY_MS).toISOString(),
      p_limit: PURGE_BATCH,
    })
    if (error) {
      const message = (error as { message?: string }).message ?? 'unknown'
      console.warn('[site-tracking] retention sweep failed:', message)
      return { ran: true, error: message }
    }
    const res = (data ?? {}) as { events?: number; sessions?: number }
    const events = Number(res.events) || 0
    const sessions = Number(res.sessions) || 0
    if (events >= PURGE_BATCH || sessions >= PURGE_BATCH) nextRunAt = 0
    return { ran: true, events, sessions }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.warn('[site-tracking] retention sweep failed:', message)
    return { ran: true, error: message }
  }
}
