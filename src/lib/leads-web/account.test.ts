import { describe, expect, it } from 'vitest'
import { compactPhone, isLeadsWebUser, resolveLandingCors } from './account'

describe('compactPhone', () => {
  it('strips spaces and punctuation, keeps the leading +', () => {
    expect(compactPhone('+51 914 547 046')).toBe('+51914547046')
    expect(compactPhone('(51) 914-547-046')).toBe('51914547046')
  })
  it('returns null for empty input', () => {
    expect(compactPhone(null)).toBeNull()
    expect(compactPhone('')).toBeNull()
    expect(compactPhone('  ')).toBeNull()
  })
})

describe('resolveLandingCors', () => {
  const allow = (o: string | null) => (o === 'https://ok.test' ? { 'Access-Control-Allow-Origin': o } : null)
  it('no Origin → server-to-server, no CORS headers but allowed', () => {
    expect(resolveLandingCors(null, allow)).toEqual({})
  })
  it('allowed Origin → its CORS headers', () => {
    expect(resolveLandingCors('https://ok.test', allow)).toEqual({ 'Access-Control-Allow-Origin': 'https://ok.test' })
  })
  it('disallowed Origin → rejected', () => {
    expect(resolveLandingCors('https://evil.test', allow)).toBeNull()
  })
})

describe('isLeadsWebUser', () => {
  it('is true only for the designated leads_web_user_id', () => {
    expect(isLeadsWebUser({ userId: 'u1', account: { leadsWebUserId: 'u1' } })).toBe(true)
    expect(isLeadsWebUser({ userId: 'owner', account: { leadsWebUserId: 'u1' } })).toBe(false)
  })
  it('denies everyone when unset', () => {
    expect(isLeadsWebUser({ userId: 'u1', account: { leadsWebUserId: null } })).toBe(false)
  })
})
