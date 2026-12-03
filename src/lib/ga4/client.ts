import { createSign } from 'node:crypto'

/**
 * Thin Google Analytics 4 Data API client (server only).
 *
 * Auth is the service-account flow done by hand — an RS256-signed JWT
 * assertion exchanged for an OAuth access token — so no Google SDK is
 * needed. The key comes from `GA4_SERVICE_ACCOUNT_JSON` (the whole JSON
 * key as one line) and never leaves this module: errors carry a code and
 * Google's message, never the key or the token.
 */

const DATA_API = 'https://analyticsdata.googleapis.com/v1beta/properties'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'
const TOKEN_LIFETIME_S = 3600
/** Refresh this long before Google's expiry, so a token never dies mid-request. */
const REFRESH_MARGIN_MS = 5 * 60_000
const DEFAULT_TIMEOUT_MS = 10_000

export type Ga4ErrorCode =
  | 'not_configured'
  | 'auth'
  | 'quota'
  | 'bad_request'
  | 'timeout'
  | 'network'
  | 'http'

export class Ga4Error extends Error {
  readonly code: Ga4ErrorCode
  readonly status?: number
  constructor(code: Ga4ErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'Ga4Error'
    this.code = code
    this.status = status
  }
}

// ---------------------------------------------------------------------------
// Request / response shapes (only the parts this app uses)
// ---------------------------------------------------------------------------

export interface Ga4DateRange {
  startDate: string
  endDate: string
  name?: string
}

export interface Ga4StringFilter {
  matchType?: 'EXACT' | 'BEGINS_WITH' | 'ENDS_WITH' | 'CONTAINS' | 'FULL_REGEXP' | 'PARTIAL_REGEXP'
  value: string
  caseSensitive?: boolean
}

export interface Ga4Filter {
  fieldName: string
  stringFilter?: Ga4StringFilter
  inListFilter?: { values: string[]; caseSensitive?: boolean }
}

export type Ga4FilterExpression =
  | { andGroup: { expressions: Ga4FilterExpression[] } }
  | { orGroup: { expressions: Ga4FilterExpression[] } }
  | { notExpression: Ga4FilterExpression }
  | { filter: Ga4Filter }

export interface Ga4OrderBy {
  desc?: boolean
  metric?: { metricName: string }
  dimension?: { dimensionName: string }
}

export interface Ga4ReportRequest {
  dateRanges?: Ga4DateRange[]
  dimensions?: { name: string }[]
  metrics?: { name: string }[]
  dimensionFilter?: Ga4FilterExpression
  metricFilter?: Ga4FilterExpression
  orderBys?: Ga4OrderBy[]
  limit?: number | string
  keepEmptyRows?: boolean
  minuteRanges?: { name?: string; startMinutesAgo?: number; endMinutesAgo?: number }[]
}

export interface Ga4Row {
  dimensionValues?: { value?: string }[]
  metricValues?: { value?: string }[]
}

export interface Ga4ReportResponse {
  dimensionHeaders?: { name: string }[]
  metricHeaders?: { name: string; type?: string }[]
  rows?: Ga4Row[]
  rowCount?: number
}

export interface Ga4BatchResponse {
  reports?: Ga4ReportResponse[]
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface Ga4Env {
  GA4_PROPERTY_ID?: string
  GA4_SERVICE_ACCOUNT_JSON?: string
  [key: string]: string | undefined
}

export interface ServiceAccountKey {
  client_email: string
  private_key: string
  token_uri?: string
}

export function parseServiceAccount(raw: string | undefined): ServiceAccountKey | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountKey>
    if (typeof parsed.client_email !== 'string' || typeof parsed.private_key !== 'string') return null
    // A key pasted into a one-line env value sometimes keeps "\n" as two
    // characters; PEM needs real newlines.
    const privateKey = parsed.private_key.includes('\n')
      ? parsed.private_key
      : parsed.private_key.replace(/\\n/g, '\n')
    return { client_email: parsed.client_email, private_key: privateKey, token_uri: parsed.token_uri }
  } catch {
    return null
  }
}

export function isGa4Configured(env: Ga4Env = process.env): boolean {
  return !!env.GA4_PROPERTY_ID?.trim() && parseServiceAccount(env.GA4_SERVICE_ACCOUNT_JSON) !== null
}

// ---------------------------------------------------------------------------
// JWT assertion
// ---------------------------------------------------------------------------

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url')
}

export function buildJwtAssertion(sa: ServiceAccountKey, nowSeconds: number): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + TOKEN_LIFETIME_S,
    }),
  )
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${payload}`)
  const signature = signer.sign(sa.private_key).toString('base64url')
  return `${header}.${payload}.${signature}`
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export interface Ga4ClientOptions {
  env?: Ga4Env
  fetch?: typeof fetch
  now?: () => number
  timeoutMs?: number
}

export interface Ga4Client {
  runReport(body: Ga4ReportRequest): Promise<Ga4ReportResponse>
  runRealtimeReport(body: Ga4ReportRequest): Promise<Ga4ReportResponse>
  batchRunReports(requests: Ga4ReportRequest[]): Promise<Ga4BatchResponse>
}

function isAbortLike(err: unknown): boolean {
  return (
    !!err &&
    typeof err === 'object' &&
    'name' in err &&
    (err.name === 'TimeoutError' || err.name === 'AbortError')
  )
}

function codeForStatus(status: number): Ga4ErrorCode {
  if (status === 401 || status === 403) return 'auth'
  if (status === 429) return 'quota'
  if (status === 400) return 'bad_request'
  return 'http'
}

async function googleMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } | string; error_description?: string }
    if (typeof body.error === 'object' && body.error?.message) return body.error.message.slice(0, 300)
    if (typeof body.error === 'string') return `${body.error}${body.error_description ? `: ${body.error_description}` : ''}`.slice(0, 300)
  } catch {
    // non-JSON body — fall through
  }
  return res.statusText || `HTTP ${res.status}`
}

export function createGa4Client(options: Ga4ClientOptions = {}): Ga4Client {
  const env = options.env ?? process.env
  const doFetch = options.fetch ?? fetch
  const now = options.now ?? Date.now
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS

  let cached: { token: string; expiresAt: number } | null = null
  let inFlight: Promise<string> | null = null

  function config() {
    const propertyId = env.GA4_PROPERTY_ID?.trim()
    const sa = parseServiceAccount(env.GA4_SERVICE_ACCOUNT_JSON)
    if (!propertyId || !sa) throw new Ga4Error('not_configured', 'GA4 is not configured')
    return { propertyId, sa }
  }

  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await doFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
    } catch (err) {
      if (isAbortLike(err)) throw new Ga4Error('timeout', `GA4 request timed out after ${timeoutMs} ms`)
      throw new Ga4Error('network', err instanceof Error ? err.message : 'Network error')
    }
  }

  async function fetchToken(sa: ServiceAccountKey): Promise<string> {
    const assertion = buildJwtAssertion(sa, Math.floor(now() / 1000))
    const res = await send(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    })
    if (!res.ok) {
      throw new Ga4Error('auth', `Token exchange failed: ${await googleMessage(res)}`, res.status)
    }
    const body = (await res.json()) as { access_token?: string; expires_in?: number }
    if (!body.access_token) throw new Ga4Error('auth', 'Token exchange returned no access_token')
    cached = {
      token: body.access_token,
      expiresAt: now() + (body.expires_in ?? TOKEN_LIFETIME_S) * 1000,
    }
    return body.access_token
  }

  async function getAccessToken(sa: ServiceAccountKey): Promise<string> {
    if (cached && now() < cached.expiresAt - REFRESH_MARGIN_MS) return cached.token
    if (!inFlight) {
      inFlight = fetchToken(sa).finally(() => {
        inFlight = null
      })
    }
    return inFlight
  }

  async function post<T>(method: string, body: unknown): Promise<T> {
    const { propertyId, sa } = config()
    const token = await getAccessToken(sa)
    const res = await send(`${DATA_API}/${propertyId}:${method}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      if (res.status === 401) cached = null
      throw new Ga4Error(codeForStatus(res.status), `GA4 ${method} failed: ${await googleMessage(res)}`, res.status)
    }
    return (await res.json()) as T
  }

  return {
    runReport: (body) => post<Ga4ReportResponse>('runReport', body),
    runRealtimeReport: (body) => post<Ga4ReportResponse>('runRealtimeReport', body),
    batchRunReports: (requests) => post<Ga4BatchResponse>('batchRunReports', { requests }),
  }
}

let defaultClient: Ga4Client | null = null

/** Process-wide client reading `process.env`; its token cache is shared by every request. */
export function getGa4Client(): Ga4Client {
  if (!defaultClient) defaultClient = createGa4Client()
  return defaultClient
}

export const runReport = (body: Ga4ReportRequest) => getGa4Client().runReport(body)
export const runRealtimeReport = (body: Ga4ReportRequest) => getGa4Client().runRealtimeReport(body)
