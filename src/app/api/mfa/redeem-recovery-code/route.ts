import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { buildMfaCookieToken, MFA_COOKIE_MAX_AGE_SECONDS, MFA_COOKIE_NAME } from '@/lib/auth/mfa-cookie'
import { hashRecoveryCode } from '@/lib/auth/recovery-codes'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

interface RedeemBody {
  code?: unknown
}

/**
 * POST /api/mfa/redeem-recovery-code  (RQ2026-1003 Fase E)
 *
 * The fallback path for a lost authenticator device — no Supabase
 * primitive covers this (see mfa_recovery_codes migration note), so
 * this route owns the whole check: look up an unused code hash for
 * THIS user, mark it used, and set the same `wacrm_mfa_ok` cookie the
 * TOTP path sets at /api/mfa/complete.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: t('common.unauthorized') }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as RedeemBody | null
  const code = typeof body?.code === 'string' ? body.code : null
  if (!code) {
    return NextResponse.json({ error: t('mfa.invalidRecoveryCode') }, { status: 400 })
  }

  const codeHash = hashRecoveryCode(code)
  const { data: row } = await supabase
    .from('mfa_recovery_codes')
    .select('id')
    .eq('user_id', user.id)
    .eq('code_hash', codeHash)
    .is('used_at', null)
    .maybeSingle()

  if (!row) {
    return NextResponse.json({ error: t('mfa.invalidRecoveryCode') }, { status: 400 })
  }

  const { error: updateErr } = await supabase
    .from('mfa_recovery_codes')
    .update({ used_at: new Date().toISOString() })
    .eq('id', row.id)
    .is('used_at', null)
  if (updateErr) {
    console.error('[mfa/redeem-recovery-code] update failed:', updateErr)
    return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
  }

  const res = NextResponse.json({ success: true })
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
