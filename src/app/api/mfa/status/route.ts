import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { MFA_COOKIE_NAME, verifyMfaCookieToken } from '@/lib/auth/mfa-cookie'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * GET /api/mfa/status
 *
 * A dedicated, non-throwing check — deliberately NOT built on
 * getCurrentAccount(), which throws ForbiddenError for exactly this
 * condition. The client calls this right after password sign-in (and
 * once per dashboard load) to decide whether to route to
 * /mfa/enroll, /mfa/verify, or straight through.
 */
export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: t('common.unauthorized') }, { status: 401 })
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('account_id')
    .eq('user_id', user.id)
    .maybeSingle()

  if (!profile?.account_id) {
    return NextResponse.json({ required: false, verified: false })
  }

  const { data: account } = await supabase
    .from('accounts')
    .select('mfa_required')
    .eq('id', profile.account_id)
    .maybeSingle()

  const required = account?.mfa_required === true
  if (!required) {
    return NextResponse.json({ required: false, verified: false })
  }

  const cookieStore = await cookies()
  const mfaCookie = cookieStore.get(MFA_COOKIE_NAME)?.value
  const verified = verifyMfaCookieToken(mfaCookie, user.id, Math.floor(Date.now() / 1000), process.env.ENCRYPTION_KEY!)

  return NextResponse.json({ required: true, verified })
}
