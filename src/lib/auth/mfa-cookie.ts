import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Server-controlled "second factor satisfied this session" marker
 * (RQ2026-1003 Fase E). Supabase's own Authenticator Assurance Level
 * only elevates through its real `mfa.verify()` call — our recovery-
 * code path (mfa_recovery_codes, no Supabase equivalent that doesn't
 * depend on an experimental, project-level server setting) has no way
 * to raise it. Rather than trust Supabase's AAL for one path and a
 * homegrown signal for the other, both the TOTP and recovery-code
 * paths set THIS cookie — one mechanism, same shape as the existing
 * `X-Wacrm-Signature` HMAC scheme in `lib/webhooks/sign.ts`.
 *
 * Reuses ENCRYPTION_KEY as the HMAC key (already a required,
 * high-entropy secret in every deployment) rather than adding a new
 * required env var for this one feature — domain-separated from its
 * other use (AES token encryption) by the `mfa:` prefix in the signed
 * message, not by the key itself.
 */
export const MFA_COOKIE_NAME = 'wacrm_mfa_ok'
export const MFA_COOKIE_MAX_AGE_SECONDS = 12 * 60 * 60

function sign(userId: string, issuedAtSeconds: number, secret: string): string {
  return createHmac('sha256', secret).update(`mfa:${userId}:${issuedAtSeconds}`).digest('hex')
}

/** Build the cookie value to set after a successful TOTP or recovery-code check. */
export function buildMfaCookieToken(userId: string, issuedAtSeconds: number, secret: string): string {
  return `${issuedAtSeconds}.${sign(userId, issuedAtSeconds, secret)}`
}

/** Verify a cookie value presented for `userId` at `nowSeconds`. */
export function verifyMfaCookieToken(
  token: string | undefined,
  userId: string,
  nowSeconds: number,
  secret: string,
): boolean {
  if (!token) return false
  const dot = token.indexOf('.')
  if (dot < 0) return false
  const issuedAt = Number(token.slice(0, dot))
  const presented = token.slice(dot + 1)
  if (!Number.isFinite(issuedAt) || !presented) return false
  if (issuedAt > nowSeconds) return false
  if (nowSeconds - issuedAt > MFA_COOKIE_MAX_AGE_SECONDS) return false

  const expected = sign(userId, issuedAt, secret)
  if (expected.length !== presented.length) return false
  return timingSafeEqual(Buffer.from(expected), Buffer.from(presented))
}
