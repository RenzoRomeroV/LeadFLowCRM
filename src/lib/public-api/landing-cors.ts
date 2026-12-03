/**
 * CORS allowlist for the public, unauthenticated Leads Web endpoints
 * (RQ2026-1004) — called via browser `fetch()` from each landing
 * page's own domain, so there's no session to gate on. Mirrors the
 * old LeadFlow backend's `PUBLIC_LANDING_CORS_ORIGINS` env var.
 */
export const LANDING_CORS_ENV_VAR = 'LEADS_WEB_CORS_ORIGINS'

function allowedOrigins(): Set<string> {
  return new Set(
    (process.env[LANDING_CORS_ENV_VAR] ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  )
}

export function isAllowedLandingOrigin(origin: string | null): boolean {
  if (!origin) return false
  return allowedOrigins().has(origin)
}

/**
 * CORS headers for `origin`, or `null` when it isn't allow-listed —
 * callers omit CORS headers entirely in that case (never leak the
 * allowlist by echoing a disallowed origin back).
 */
export function landingCorsHeaders(origin: string | null): Record<string, string> | null {
  if (!isAllowedLandingOrigin(origin)) return null
  return {
    'Access-Control-Allow-Origin': origin as string,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  }
}
