import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isAllowedLandingOrigin, landingCorsHeaders } from './landing-cors'

const ORIGINAL = process.env.LEADS_WEB_CORS_ORIGINS
beforeEach(() => {
  process.env.LEADS_WEB_CORS_ORIGINS =
    'https://koda.solmitservices.net,https://solmitservices.net'
})
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.LEADS_WEB_CORS_ORIGINS
  else process.env.LEADS_WEB_CORS_ORIGINS = ORIGINAL
})

describe('isAllowedLandingOrigin', () => {
  it('allows an exact match from the env allowlist', () => {
    expect(isAllowedLandingOrigin('https://koda.solmitservices.net')).toBe(true)
  })
  it('rejects anything not in the allowlist', () => {
    expect(isAllowedLandingOrigin('https://evil.example.com')).toBe(false)
  })
  it('rejects when the env var is unset or empty', () => {
    delete process.env.LEADS_WEB_CORS_ORIGINS
    expect(isAllowedLandingOrigin('https://koda.solmitservices.net')).toBe(false)
  })
  it('rejects a null origin', () => {
    expect(isAllowedLandingOrigin(null)).toBe(false)
  })
})

describe('landingCorsHeaders', () => {
  it('returns Access-Control headers echoing the allowed origin', () => {
    const headers = landingCorsHeaders('https://koda.solmitservices.net')
    expect(headers).toMatchObject({
      'Access-Control-Allow-Origin': 'https://koda.solmitservices.net',
      'Access-Control-Allow-Methods': expect.stringContaining('POST'),
    })
  })
  it('returns null for a disallowed origin (no headers at all)', () => {
    expect(landingCorsHeaders('https://evil.example.com')).toBeNull()
  })
})
