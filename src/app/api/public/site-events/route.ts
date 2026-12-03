import { after, NextResponse } from 'next/server'

import { landingCorsHeaders } from '@/lib/public-api/landing-cors'
import { checkRateLimit, getClientIp, RATE_LIMITS, rateLimitResponse } from '@/lib/rate-limit'
import { siteTrackingAdmin } from '@/lib/site-tracking/admin-client'
import { applySessionGeo } from '@/lib/site-tracking/geo'
import { getTrackingAccountId, ingestSiteEvents } from '@/lib/site-tracking/ingest'
import { MAX_BODY_BYTES, parseSitePayload } from '@/lib/site-tracking/payload'

export const maxDuration = 30

/**
 * POST /api/public/site-events  (unauthenticated)
 *
 * Tracking Solmit etapa 2: solmitsac.net's own per-visitor log. The page
 * sends batches with `navigator.sendBeacon` (a `text/plain` body, so no
 * preflight) or `fetch(..., { keepalive: true })`; the body is read as
 * text and JSON-parsed either way. Contract:
 * docs/superpowers/specs/2026-11-30-tracking-solmit-etapa2-design.md.
 *
 * - Browsers only: a missing or non-allow-listed `Origin` is a 403
 *   (unlike the lead capture, there is no server-to-server caller).
 * - 204 on success — and also when there is nothing to store (crawler,
 *   empty batch, no Leads Web account), so the page never retries those.
 * - Bad payloads are 400 (413 when over 32 KB) with a short code; a
 *   database failure is a generic 503. Nothing internal is ever echoed.
 * - Geolocation never delays the response: it runs in `after()`, which a
 *   self-hosted Node server (`next start`, our Docker image) executes once
 *   the 204 has been sent, still inside this process and bounded by the
 *   3 s ipinfo timeout. It only happens while a session has no place yet.
 *
 * Same threat model as the lead capture: CORS + rate limits stop
 * browsers and casual scripts, not a determined forger.
 */
export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  const cors = origin ? landingCorsHeaders(origin) : null
  if (!cors) return NextResponse.json({ error: 'forbidden' }, { status: 403 })

  const serverIp = getClientIp(request)
  const ipLimit = checkRateLimit(`site-events-ip:${serverIp}`, RATE_LIMITS.siteEventsIp)
  if (!ipLimit.success) return withCors(rateLimitResponse(ipLimit), cors)

  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return withCors(NextResponse.json({ error: 'too_large' }, { status: 413 }), cors)
  }

  let text: string
  try {
    text = await request.text()
  } catch {
    return withCors(NextResponse.json({ error: 'invalid_body' }, { status: 400 }), cors)
  }

  const now = new Date()
  const parsed = parseSitePayload(text, now.getTime())
  if (!parsed.ok) {
    const status = parsed.error === 'too_large' ? 413 : 400
    return withCors(NextResponse.json({ error: parsed.error }, { status }), cors)
  }
  const { payload } = parsed

  const visitorLimit = checkRateLimit(`site-events-visitor:${payload.visitorId}`, RATE_LIMITS.siteEventsVisitor)
  if (!visitorLimit.success) return withCors(rateLimitResponse(visitorLimit), cors)

  if (payload.events.length === 0) return noContent(cors)

  const db = siteTrackingAdmin()
  try {
    const accountId = await getTrackingAccountId(db, now)
    if (!accountId) {
      console.warn('[site-events] no Leads Web account configured — batch dropped')
      return noContent(cors)
    }

    const result = await ingestSiteEvents(db, {
      accountId,
      payload,
      serverIp,
      userAgent: request.headers.get('user-agent'),
      originHost: hostOf(origin),
      now,
    })

    if (result.stored && result.needsGeo && result.ip) {
      const ip = result.ip
      after(() => applySessionGeo(db, payload.sessionId, ip))
    }
    return noContent(cors)
  } catch (err) {
    console.error('[site-events] ingest failed:', err instanceof Error ? err.message : err)
    return withCors(NextResponse.json({ error: 'unavailable' }, { status: 503 }), cors)
  }
}

export async function OPTIONS(request: Request) {
  const origin = request.headers.get('origin')
  const headers = origin ? landingCorsHeaders(origin) : null
  if (!headers) return new NextResponse(null, { status: 403 })
  return new NextResponse(null, { status: 204, headers: { ...headers, 'Access-Control-Max-Age': '600' } })
}

function hostOf(origin: string | null): string | null {
  if (!origin) return null
  try {
    return new URL(origin).hostname
  } catch {
    return null
  }
}

function noContent(cors: Record<string, string>): NextResponse {
  return new NextResponse(null, { status: 204, headers: cors })
}

function withCors(res: NextResponse, cors: Record<string, string>): NextResponse {
  for (const [key, value] of Object.entries(cors)) res.headers.set(key, value)
  return res
}
