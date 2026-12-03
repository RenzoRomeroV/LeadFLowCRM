import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'
import { refreshAccessToken } from './google-api'

export interface GoogleCalendarAccess {
  accessToken: string
  calendarId: string
  timezone: string
  /** 0=Monday .. 6=Sunday. */
  workDays: number[]
  openTime: string
  closeTime: string
  slotDurationMinutes: number
}

interface GoogleCalendarAccountRow {
  calendar_id: string
  refresh_token: string
  active: boolean
  timezone: string
  work_days: number[]
  open_time: string
  close_time: string
  slot_duration_minutes: number
}

/**
 * Load the account's connected Google Calendar and exchange its stored
 * refresh token for a fresh access token. Returns null when there's no
 * connection or it's inactive — callers treat that as "book/modify
 * can't reach Google right now", not a crash.
 *
 * No access-token caching, matching LeadFlow's own simplicity (and
 * src/lib/social/meta-api.ts's lack of caching for Page tokens): every
 * appointment write refreshes first rather than tracking expiry.
 */
export async function getGoogleCalendarAccess(
  supabase: SupabaseClient,
  accountId: string,
): Promise<GoogleCalendarAccess | null> {
  const { data, error } = await supabase
    .from('google_calendar_accounts')
    .select('calendar_id, refresh_token, active, timezone, work_days, open_time, close_time, slot_duration_minutes')
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) {
    console.error('[getGoogleCalendarAccess] lookup error:', error)
    throw error
  }
  const row = data as GoogleCalendarAccountRow | null
  if (!row || !row.active) return null

  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET not configured')
  }

  const accessToken = await refreshAccessToken({
    clientId,
    clientSecret,
    refreshToken: decrypt(row.refresh_token),
  })
  return {
    accessToken,
    calendarId: row.calendar_id,
    timezone: row.timezone,
    workDays: row.work_days,
    // PostgREST returns a TIME column as "HH:MM:SS" — trim to "HH:MM"
    // for src/lib/ai/availability.ts's format.
    openTime: row.open_time.slice(0, 5),
    closeTime: row.close_time.slice(0, 5),
    slotDurationMinutes: row.slot_duration_minutes,
  }
}
