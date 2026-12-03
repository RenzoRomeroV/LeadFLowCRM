import { NextResponse } from 'next/server'
import { MFA_COOKIE_NAME } from '@/lib/auth/mfa-cookie'

/**
 * POST /api/mfa/clear-cookie  (RQ2026-1003 Fase E)
 *
 * Called from useAuth()'s signOut(), before the Supabase session
 * itself is cleared. Without this, `wacrm_mfa_ok` outlives the
 * session it was set for: on a shared browser, signing out and back
 * in as the same account within the cookie's 12h window would skip
 * the second factor entirely — found while live-testing the
 * enroll → logout → re-login flow.
 */
export async function POST() {
  const res = NextResponse.json({ success: true })
  res.cookies.set(MFA_COOKIE_NAME, '', {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
  })
  return res
}
