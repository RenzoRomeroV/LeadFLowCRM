import { encrypt, decrypt } from './encryption'

export const PENDING_SESSION_COOKIE = 'wa_es_pending'
export const PENDING_SESSION_MAX_AGE_S = 600

/**
 * Sesión pendiente de Embedded Signup. El `code` de Meta es de un solo uso,
 * así que el token intercambiado se sella (AES-GCM) en una cookie httpOnly
 * mientras el usuario elige número. Atada a la cuenta y con expiración.
 */
export function sealPendingSession(
  s: { accountId: string; wabaId: string; accessToken: string },
  now: number = Date.now(),
): string {
  return encrypt(
    JSON.stringify({
      accountId: s.accountId,
      wabaId: s.wabaId,
      accessToken: s.accessToken,
      exp: now + PENDING_SESSION_MAX_AGE_S * 1000,
    }),
  )
}

export function openPendingSession(
  sealed: string | undefined,
  accountId: string,
  now: number = Date.now(),
): { wabaId: string; accessToken: string } | null {
  if (!sealed) return null
  try {
    const p = JSON.parse(decrypt(sealed))
    if (
      !p ||
      typeof p !== 'object' ||
      typeof p.accountId !== 'string' ||
      typeof p.wabaId !== 'string' ||
      typeof p.accessToken !== 'string' ||
      typeof p.exp !== 'number'
    )
      return null
    if (p.accountId !== accountId) return null
    if (now > p.exp) return null
    return { wabaId: p.wabaId, accessToken: p.accessToken }
  } catch {
    return null
  }
}
