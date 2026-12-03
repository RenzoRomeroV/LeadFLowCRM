import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { buildMfaCookieToken, MFA_COOKIE_MAX_AGE_SECONDS, MFA_COOKIE_NAME } from '@/lib/auth/mfa-cookie'
import { generateRecoveryCodes, hashRecoveryCode } from '@/lib/auth/recovery-codes'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

interface CompleteBody {
  factorId?: unknown
  code?: unknown
  /** True only on the enrollment flow (the client sets it right after a
   *  fresh `mfa.enroll()`) — gates whether we mint a fresh set of
   *  recovery codes. A client lying about this only mints its own
   *  account extra codes, not a privilege escalation, so we trust it. */
  isEnrollment?: unknown
}

/**
 * POST /api/mfa/complete  (RQ2026-1003 Fase E)
 *
 * Verifies a TOTP code against an already-enrolled factor using
 * Supabase's own challenge/verify (never reimplemented here), then
 * sets the app's own `wacrm_mfa_ok` cookie — the single mechanism
 * getCurrentAccount() checks, shared with the recovery-code path at
 * /api/mfa/redeem-recovery-code.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: t('common.unauthorized') }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as CompleteBody | null
  const factorId = typeof body?.factorId === 'string' ? body.factorId : null
  const code = typeof body?.code === 'string' ? body.code : null
  const isEnrollment = body?.isEnrollment === true
  if (!factorId || !code) {
    return NextResponse.json({ error: t('mfa.missingFields') }, { status: 400 })
  }

  const { data: challenge, error: challengeErr } = await supabase.auth.mfa.challenge({ factorId })
  if (challengeErr || !challenge) {
    return NextResponse.json({ error: t('mfa.invalidCode') }, { status: 400 })
  }

  const { error: verifyErr } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code,
  })
  if (verifyErr) {
    return NextResponse.json({ error: t('mfa.invalidCode') }, { status: 400 })
  }

  let recoveryCodes: string[] | null = null
  if (isEnrollment) {
    recoveryCodes = generateRecoveryCodes()
    const { error: insertErr } = await supabase.from('mfa_recovery_codes').insert(
      recoveryCodes.map((rc) => ({ user_id: user.id, code_hash: hashRecoveryCode(rc) })),
    )
    if (insertErr) {
      console.error('[mfa/complete] recovery code insert failed:', insertErr)
      return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
    }
  }

  const res = NextResponse.json({ recoveryCodes })
  const nowSeconds = Math.floor(Date.now() / 1000)
  res.cookies.set(MFA_COOKIE_NAME, buildMfaCookieToken(user.id, nowSeconds, process.env.ENCRYPTION_KEY!), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: MFA_COOKIE_MAX_AGE_SECONDS,
    path: '/',
  })
  return res
}
