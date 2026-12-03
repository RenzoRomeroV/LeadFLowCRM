// ============================================================
// MFA recovery-code utilities — pure, server-side, no Supabase.
// Same "hash at rest, show plaintext exactly once" shape as
// src/lib/auth/invitations.ts's token_hash — a leaked DB snapshot
// (mfa_recovery_codes) never yields a usable code.
// ============================================================

import { createHash, randomBytes } from 'node:crypto'

export const RECOVERY_CODE_COUNT = 10

/** One code: 8 random bytes, hex, grouped for readability (XXXX-XXXX-XXXX-XXXX). */
function generateOne(): string {
  const hex = randomBytes(8).toString('hex').toUpperCase()
  return hex.match(/.{1,4}/g)!.join('-')
}

export function generateRecoveryCodes(count: number = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, generateOne)
}

/** Case/separator-insensitive canonical form, used both before hashing and for user-facing re-entry. */
export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^0-9A-F]/g, '')
}

/** Deterministic SHA-256 of the normalized code. Store this; never the plaintext. */
export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex')
}
