import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getBaseUrl } from '@/lib/base-url'
import { buildAuthorizationUrl } from '@/lib/google-calendar/google-api'
import {
  GOOGLE_STATE_COOKIE_NAME,
  generateState,
  stateCookieOptions,
} from '@/lib/social/oauth-state'

export async function GET(request: Request) {
  try {
    const { userId } = await requireRole('admin')

    const limit = checkRateLimit(`google-connect:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const clientId = process.env.GOOGLE_CLIENT_ID
    if (!clientId) {
      console.error('[google-calendar/connect] GOOGLE_CLIENT_ID not configured')
      const query = new URLSearchParams({ tab: 'google', error: 'not_configured' })
      return NextResponse.redirect(new URL(`/settings?${query.toString()}`, getBaseUrl(request)))
    }

    const state = generateState()
    const redirectUri = `${getBaseUrl(request)}/api/google-calendar/callback`
    const url = buildAuthorizationUrl(clientId, redirectUri, state)

    const response = NextResponse.redirect(url, 302)
    response.cookies.set(GOOGLE_STATE_COOKIE_NAME, state, stateCookieOptions())
    return response
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in google-calendar connect GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
