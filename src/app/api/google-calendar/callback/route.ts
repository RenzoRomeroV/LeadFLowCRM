import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getBaseUrl } from '@/lib/base-url'
import { encrypt } from '@/lib/whatsapp/encryption'
import { exchangeCode, getUserEmail } from '@/lib/google-calendar/google-api'
import { GOOGLE_STATE_COOKIE_NAME } from '@/lib/social/oauth-state'

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return null
}

function redirectToSettings(request: Request, params: Record<string, string>) {
  const query = new URLSearchParams({ tab: 'google', ...params })
  return NextResponse.redirect(new URL(`/settings?${query.toString()}`, getBaseUrl(request)))
}

export async function GET(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')

    const limit = checkRateLimit(`google-callback:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const url = new URL(request.url)
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    const cookieState = readCookie(request, GOOGLE_STATE_COOKIE_NAME)

    if (!code || !state || !cookieState || state !== cookieState) {
      return redirectToSettings(request, { error: 'state_mismatch' })
    }

    const clientId = process.env.GOOGLE_CLIENT_ID
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET
    if (!clientId || !clientSecret) {
      console.error('[google-calendar/callback] GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET not configured')
      return redirectToSettings(request, { error: 'not_configured' })
    }

    try {
      const redirectUri = `${getBaseUrl(request)}/api/google-calendar/callback`
      const { accessToken, refreshToken } = await exchangeCode({
        clientId,
        clientSecret,
        redirectUri,
        code,
      })
      const email = await getUserEmail(accessToken)
      const encryptedRefreshToken = encrypt(refreshToken)

      // Only the connection columns — never the availability settings
      // (timezone/work_days/open_time/close_time/slot_duration_minutes),
      // so a reconnect never wipes out availability the admin already
      // configured. A brand-new row gets those from the table's own
      // defaults.
      const { error: upsertErr } = await supabase.from('google_calendar_accounts').upsert(
        {
          account_id: accountId,
          google_email: email,
          refresh_token: encryptedRefreshToken,
          active: true,
        },
        { onConflict: 'account_id' },
      )
      if (upsertErr) {
        console.error('[google-calendar/callback] failed to save connection:', upsertErr)
        return redirectToSettings(request, { error: 'connect_failed' })
      }

      return redirectToSettings(request, { connected: '1' })
    } catch (error) {
      console.error('[google-calendar/callback] Google connect failed:', error)
      return redirectToSettings(request, { error: 'connect_failed' })
    }
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in google-calendar callback GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
