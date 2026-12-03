import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getBaseUrl } from '@/lib/base-url'
import { buildAuthorizationUrl } from '@/lib/social/meta-api'
import {
  generateState,
  POPUP_COOKIE_NAME,
  STATE_COOKIE_NAME,
  stateCookieOptions,
} from '@/lib/social/oauth-state'

export async function GET(request: Request) {
  try {
    const { userId } = await requireRole('admin')

    const limit = checkRateLimit(`social-connect:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const appId = process.env.META_APP_ID
    if (!appId) {
      console.error('[social/connect] META_APP_ID not configured')
      const query = new URLSearchParams({ tab: 'social', error: 'not_configured' })
      return NextResponse.redirect(new URL(`/settings?${query.toString()}`, getBaseUrl(request)))
    }

    const state = generateState()
    // Meta-facing redirect_uri must be the exact absolute URL registered
    // with the app — resolved the same way as invite links, never a bare
    // env-var read that silently becomes "undefined/..." when unset.
    const redirectUri = `${getBaseUrl(request)}/api/social/callback`
    const url = buildAuthorizationUrl(appId, redirectUri, state)

    const response = NextResponse.redirect(url, 302)
    response.cookies.set(STATE_COOKIE_NAME, state, stateCookieOptions())
    const popup = new URL(request.url).searchParams.get('popup') === '1'
    response.cookies.set(POPUP_COOKIE_NAME, popup ? '1' : '', {
      ...stateCookieOptions(),
      ...(popup ? {} : { maxAge: 0 }),
    })
    return response
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in social connect GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
