import { describe, expect, it } from 'vitest'
import { buildMfaCookieToken, MFA_COOKIE_MAX_AGE_SECONDS, verifyMfaCookieToken } from './mfa-cookie'

describe('mfa cookie token', () => {
  const secret = 'test-secret'

  it('verifies a token it just built, for the same user', () => {
    const now = 1_700_000_000
    const token = buildMfaCookieToken('user-1', now, secret)
    expect(verifyMfaCookieToken(token, 'user-1', now, secret)).toBe(true)
  })

  it('rejects a token built for a different user', () => {
    const now = 1_700_000_000
    const token = buildMfaCookieToken('user-1', now, secret)
    expect(verifyMfaCookieToken(token, 'user-2', now, secret)).toBe(false)
  })

  it('rejects a token signed with a different secret', () => {
    const now = 1_700_000_000
    const token = buildMfaCookieToken('user-1', now, secret)
    expect(verifyMfaCookieToken(token, 'user-1', now, 'wrong-secret')).toBe(false)
  })

  it('rejects a token older than the max age', () => {
    const issuedAt = 1_700_000_000
    const token = buildMfaCookieToken('user-1', issuedAt, secret)
    const tooLate = issuedAt + MFA_COOKIE_MAX_AGE_SECONDS + 1
    expect(verifyMfaCookieToken(token, 'user-1', tooLate, secret)).toBe(false)
  })

  it('accepts a token right at the max age boundary', () => {
    const issuedAt = 1_700_000_000
    const token = buildMfaCookieToken('user-1', issuedAt, secret)
    const stillOk = issuedAt + MFA_COOKIE_MAX_AGE_SECONDS
    expect(verifyMfaCookieToken(token, 'user-1', stillOk, secret)).toBe(true)
  })

  it('rejects malformed or empty input without throwing', () => {
    expect(verifyMfaCookieToken(undefined, 'user-1', 1_700_000_000, secret)).toBe(false)
    expect(verifyMfaCookieToken('', 'user-1', 1_700_000_000, secret)).toBe(false)
    expect(verifyMfaCookieToken('not-a-real-token', 'user-1', 1_700_000_000, secret)).toBe(false)
  })

  it('rejects a timestamp claiming to be in the future', () => {
    const now = 1_700_000_000
    const token = buildMfaCookieToken('user-1', now + 1000, secret)
    expect(verifyMfaCookieToken(token, 'user-1', now, secret)).toBe(false)
  })
})
