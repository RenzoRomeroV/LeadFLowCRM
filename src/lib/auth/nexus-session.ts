import type { NexusRedeemResult } from './nexus-impersonation'

/**
 * Turns a Nexus "Entrar como" token into a CRM session for that same user.
 * Fails closed at every step; the user's password is never read or changed
 * (a one-off magic-link hash is generated and verified server-side, nothing
 * is emailed).
 */
export interface NexusSessionDeps {
  redeem: (token: string) => Promise<NexusRedeemResult>
  getUser: (id: string) => Promise<{ id: string; email: string | null } | null>
  /** admin.generateLink({ type: 'magiclink' }) → properties.hashed_token */
  magicLinkHash: (email: string) => Promise<string | null>
  /** verifyOtp with the hash on the cookie-bound server client. */
  verifyHash: (tokenHash: string) => Promise<boolean>
  audit: (entry: { userId: string | null; email: string | null; outcome: string }) => void
}

export type NexusSessionResponse = { status: number; body: { ok: true } | { error: string } }

export async function startNexusSession(token: string, d: NexusSessionDeps): Promise<NexusSessionResponse> {
  const redeemed = await d.redeem(token)
  if (!redeemed.ok) {
    d.audit({ userId: null, email: null, outcome: redeemed.reason })
    return redeemed.reason === 'invalid_token'
      ? { status: 401, body: { error: 'invalid_token' } }
      : { status: 503, body: { error: redeemed.reason } }
  }

  const user = await d.getUser(redeemed.userId)
  if (!user?.email) {
    d.audit({ userId: redeemed.userId, email: redeemed.email, outcome: 'user_not_found' })
    return { status: 404, body: { error: 'user_not_found' } }
  }
  if (user.email.trim().toLowerCase() !== redeemed.email) {
    d.audit({ userId: redeemed.userId, email: redeemed.email, outcome: 'user_mismatch' })
    return { status: 403, body: { error: 'user_mismatch' } }
  }

  const hash = await d.magicLinkHash(user.email)
  if (!hash || !(await d.verifyHash(hash))) {
    d.audit({ userId: user.id, email: redeemed.email, outcome: 'session_failed' })
    return { status: 500, body: { error: 'session_failed' } }
  }
  d.audit({ userId: user.id, email: redeemed.email, outcome: 'ok' })
  return { status: 200, body: { ok: true } }
}
