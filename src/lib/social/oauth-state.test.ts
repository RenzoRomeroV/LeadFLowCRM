import { describe, expect, it } from 'vitest'
import { generateState, STATE_COOKIE_NAME, stateCookieOptions } from './oauth-state'

describe('generateState', () => {
  it('returns a 48-character hex string, different each call', () => {
    const a = generateState()
    const b = generateState()
    expect(a).toMatch(/^[0-9a-f]{48}$/)
    expect(a).not.toBe(b)
  })
})

describe('STATE_COOKIE_NAME', () => {
  it('is social_oauth_state', () => {
    expect(STATE_COOKIE_NAME).toBe('social_oauth_state')
  })
})

describe('stateCookieOptions', () => {
  it('is httpOnly, secure, sameSite lax, with a 10 minute maxAge', () => {
    const opts = stateCookieOptions()
    expect(opts).toEqual({ httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/' })
  })
})
