/**
 * Google OAuth + Calendar API helpers (RQ2026-1002).
 *
 * Mirrors src/lib/social/meta-api.ts's shape/conventions for the
 * equivalent Facebook/Instagram OAuth flow: named-params functions,
 * one file per external API family.
 */

const OAUTH_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo'
const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3'

// These run on the live WhatsApp auto-reply hot path (availability
// checks, propose, confirm) — unlike every other provider call in this
// codebase, none of these fetches had a timeout, risking blowing the
// webhook's own maxDuration budget if Google stalls. Mirrors the AI
// providers' own per-call timeout approach (src/lib/ai/defaults.ts).
const GOOGLE_API_TIMEOUT_MS = 15_000

// calendar.events (create/update/delete the appointment events this
// feature manages) + calendar.freebusy (check availability without
// needing read access to the event details themselves) + the OIDC
// email scope (to label the connection with the connected Google
// account, same as Facebook's connected-Page name).
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ')

export function buildAuthorizationUrl(clientId: string, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES,
    state,
    // offline + consent together are what make Google actually issue a
    // refresh_token — without `prompt=consent`, a user who has already
    // granted these scopes once gets silently re-authenticated with NO
    // refresh_token in the response (Google only issues one on the
    // first consent, or when explicitly re-prompted).
    access_type: 'offline',
    prompt: 'consent',
  })
  return `${OAUTH_AUTH_URL}?${params.toString()}`
}

export interface ExchangeCodeArgs {
  clientId: string
  clientSecret: string
  redirectUri: string
  code: string
}

export interface ExchangeCodeResult {
  accessToken: string
  refreshToken: string
}

async function readGoogleError(response: Response, fallback: string): Promise<Error> {
  let message = fallback
  try {
    const body = (await response.json()) as { error?: string; error_description?: string }
    if (body.error) {
      message = body.error_description ? `${body.error}: ${body.error_description}` : body.error
    }
  } catch {
    // non-JSON body — keep the fallback
  }
  return new Error(message)
}

export async function exchangeCode(args: ExchangeCodeArgs): Promise<ExchangeCodeResult> {
  const params = new URLSearchParams({
    client_id: args.clientId,
    client_secret: args.clientSecret,
    redirect_uri: args.redirectUri,
    code: args.code,
    grant_type: 'authorization_code',
  })
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw await readGoogleError(response, `Google OAuth error: ${response.status}`)
  }
  const data = (await response.json()) as { access_token?: string; refresh_token?: string }
  if (!data.access_token) {
    throw new Error('Google OAuth response did not include an access token.')
  }
  if (!data.refresh_token) {
    // Without this, the connection silently can't be used again once
    // the short-lived access token expires — surface it as a failure
    // now rather than a confusing "connected" that stops working in an
    // hour. The caller (the callback route) should tell the admin to
    // disconnect any prior Google connection for this app in their own
    // Google Account settings and reconnect, so Google re-prompts.
    throw new Error(
      'Google did not return a refresh token. Revoke this app’s access in your Google Account and reconnect.',
    )
  }
  return { accessToken: data.access_token, refreshToken: data.refresh_token }
}

export interface RefreshAccessTokenArgs {
  clientId: string
  clientSecret: string
  refreshToken: string
}

/**
 * Exchange a stored refresh token for a fresh access token. No
 * access-token caching, matching LeadFlow's own simplicity: every
 * Calendar operation refreshes first rather than tracking expiry.
 */
export async function refreshAccessToken(args: RefreshAccessTokenArgs): Promise<string> {
  const params = new URLSearchParams({
    client_id: args.clientId,
    client_secret: args.clientSecret,
    refresh_token: args.refreshToken,
    grant_type: 'refresh_token',
  })
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw await readGoogleError(response, `Google OAuth error: ${response.status}`)
  }
  const data = (await response.json()) as { access_token?: string }
  if (!data.access_token) {
    throw new Error('Google OAuth refresh response did not include an access token.')
  }
  return data.access_token
}

export async function getUserEmail(accessToken: string): Promise<string> {
  const response = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw await readGoogleError(response, `Google API error: ${response.status}`)
  }
  const data = (await response.json()) as { email?: string }
  if (!data.email) {
    throw new Error('Google userinfo response did not include an email.')
  }
  return data.email
}

async function readGoogleApiError(response: Response, fallback: string): Promise<Error> {
  let message = fallback
  try {
    const body = (await response.json()) as { error?: { message?: string } }
    if (body.error?.message) message = body.error.message
  } catch {
    // non-JSON body — keep the fallback
  }
  return new Error(message)
}

export interface CreateEventArgs {
  accessToken: string
  calendarId: string
  summary: string
  description?: string
  startIso: string
  endIso: string
  timezone: string
  attendeeEmail: string
}

export interface CreateEventResult {
  eventId: string
  meetLink: string | null
}

/**
 * Create a calendar event for an appointment, with a Google Meet link
 * auto-generated via `conferenceData` (same mechanism LeadFlow uses —
 * Google creates the Meet room, we just extract the URL) and the
 * client invited as an attendee. `sendUpdates=all` is what sends the
 * client their own invite email with accept/decline buttons — Google's
 * own native invite, not something this app sends itself.
 */
export async function createEvent(args: CreateEventArgs): Promise<CreateEventResult> {
  const url = `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(args.calendarId)}/events?conferenceDataVersion=1&sendUpdates=all`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${args.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: args.summary,
      description: args.description,
      start: { dateTime: args.startIso, timeZone: args.timezone },
      end: { dateTime: args.endIso, timeZone: args.timezone },
      attendees: [{ email: args.attendeeEmail }],
      conferenceData: {
        createRequest: {
          requestId: crypto.randomUUID(),
          conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      },
    }),
    signal: AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw await readGoogleApiError(response, `Google Calendar error: ${response.status}`)
  }
  const data = (await response.json()) as {
    id?: string
    conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
  }
  if (!data.id) {
    throw new Error('Google Calendar response did not include an event id.')
  }
  const videoEntry = data.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')
  return { eventId: data.id, meetLink: videoEntry?.uri ?? null }
}

export interface DeleteEventArgs {
  accessToken: string
  calendarId: string
  eventId: string
}

/**
 * Delete a calendar event (cancel/reschedule). 404/410 (already
 * deleted, or Google's "gone" status for a cancelled event) is treated
 * as success — idempotent from this app's point of view, since the
 * end state ("no live event") is the same either way.
 */
export async function deleteEvent(args: DeleteEventArgs): Promise<void> {
  const url = `${CALENDAR_API_BASE}/calendars/${encodeURIComponent(args.calendarId)}/events/${encodeURIComponent(args.eventId)}?sendUpdates=all`
  const response = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${args.accessToken}` },
    signal: AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS),
  })
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    throw await readGoogleApiError(response, `Google Calendar error: ${response.status}`)
  }
}

export interface QueryFreeBusyArgs {
  accessToken: string
  calendarId: string
  timeMinIso: string
  timeMaxIso: string
}

export interface BusyInterval {
  start: string
  end: string
}

/**
 * Which intervals in `[timeMinIso, timeMaxIso)` are already busy on
 * this calendar — the input to the availability computation
 * (src/lib/ai/availability.ts). No event details are read, matching
 * the narrower `calendar.freebusy` scope (vs. full calendar read
 * access) this app requests.
 */
export async function queryFreeBusy(args: QueryFreeBusyArgs): Promise<BusyInterval[]> {
  const response = await fetch(`${CALENDAR_API_BASE}/freeBusy`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${args.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      timeMin: args.timeMinIso,
      timeMax: args.timeMaxIso,
      items: [{ id: args.calendarId }],
    }),
    signal: AbortSignal.timeout(GOOGLE_API_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw await readGoogleApiError(response, `Google Calendar error: ${response.status}`)
  }
  const data = (await response.json()) as {
    calendars?: Record<string, { busy?: BusyInterval[] }>
  }
  return data.calendars?.[args.calendarId]?.busy ?? []
}
