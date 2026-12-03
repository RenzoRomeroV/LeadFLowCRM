import { NextResponse } from 'next/server'
import { supabaseAdmin } from '../admin-client'
import { checkRateLimit, rateLimitResponse, getClientIp, RATE_LIMITS } from '@/lib/rate-limit'
import { landingCorsHeaders } from '@/lib/public-api/landing-cors'
import { compactPhone, findLeadsWebAccount, resolveLandingCors } from '@/lib/leads-web/account'

/**
 * GET /api/public/leads-web/whatsapp-number  (unauthenticated)
 *
 * Returns the account's cached WhatsApp display number so landing
 * pages can build their "enviar WhatsApp" button link without each
 * one hardcoding/duplicating the number (RQ2026-1004).
 */
export async function GET(request: Request) {
  const corsHeaders = resolveLandingCors(request.headers.get('origin'), landingCorsHeaders)
  if (!corsHeaders) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }

  const ip = getClientIp(request)
  const limit = checkRateLimit(`leads-web-whatsapp-number:${ip}`, RATE_LIMITS.leadsWebPublicRead)
  if (!limit.success) {
    const res = rateLimitResponse(limit)
    for (const [key, value] of Object.entries(corsHeaders)) res.headers.set(key, value)
    return res
  }

  const db = supabaseAdmin()
  const { data: accountRow } = await findLeadsWebAccount(db)

  let displayPhoneNumber: string | null = null
  if (accountRow) {
    const { data: config } = await db
      .from('whatsapp_config')
      .select('display_phone_number, status')
      .eq('account_id', accountRow.id)
      .maybeSingle()
    // Only a live, connected number is useful to a landing page — a
    // disconnected/never-registered row's cached number (if any) is
    // stale and shouldn't be handed out as if it still receives
    // messages.
    if (config?.status === 'connected') {
      // Compact form ("+51914547046"), what the old endpoint returned.
      displayPhoneNumber = compactPhone(config.display_phone_number)
    }
  }

  // Field name matches what the real landing clients read
  // (Koda/AI-Native/Solmit all read `data.whatsapp_number`) — found in
  // review that `display_phone_number` was never the actual contract.
  const res = NextResponse.json({ whatsapp_number: displayPhoneNumber }, { status: 200 })
  for (const [key, value] of Object.entries(corsHeaders)) res.headers.set(key, value)
  return res
}

export async function OPTIONS(request: Request) {
  const headers = landingCorsHeaders(request.headers.get('origin'))
  if (!headers) return new NextResponse(null, { status: 403 })
  return new NextResponse(null, { status: 204, headers })
}
