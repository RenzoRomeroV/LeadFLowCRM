import { describe, expect, it } from 'vitest'
import { normalizeLandingPhone } from './normalize-landing-phone'

describe('normalizeLandingPhone', () => {
  it('prepends +51 to a bare 9-digit Peru mobile starting with 9', () => {
    expect(normalizeLandingPhone('987654321')).toBe('51987654321')
  })
  it('accepts a number that already has a + and country code', () => {
    expect(normalizeLandingPhone('+51987654321')).toBe('51987654321')
  })
  it('accepts a number with the country code but no +', () => {
    expect(normalizeLandingPhone('51987654321')).toBe('51987654321')
  })
  it('strips spaces/dashes before normalizing', () => {
    expect(normalizeLandingPhone('987 654 321')).toBe('51987654321')
  })
  it('returns null for empty/garbage input', () => {
    expect(normalizeLandingPhone('')).toBeNull()
    expect(normalizeLandingPhone('abc')).toBeNull()
    expect(normalizeLandingPhone(null)).toBeNull()
    expect(normalizeLandingPhone(undefined)).toBeNull()
  })
  it('returns null for a number that is not valid E.164 even after normalization', () => {
    expect(normalizeLandingPhone('123')).toBeNull()
  })
})
