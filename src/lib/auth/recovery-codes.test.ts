import { describe, expect, it } from 'vitest'
import { generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode, RECOVERY_CODE_COUNT } from './recovery-codes'

describe('generateRecoveryCodes', () => {
  it('generates RECOVERY_CODE_COUNT distinct, dash-grouped codes', () => {
    const codes = generateRecoveryCodes()
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT)
    expect(new Set(codes).size).toBe(RECOVERY_CODE_COUNT)
    for (const code of codes) {
      expect(code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/)
    }
  })
})

describe('normalizeRecoveryCode + hashRecoveryCode', () => {
  it('normalizes case and separators before hashing, so entry variants match', () => {
    const [code] = generateRecoveryCodes(1)
    const lower = code.toLowerCase()
    const noDashes = code.replace(/-/g, '')
    const spaced = `  ${code}  `
    const expected = hashRecoveryCode(code)
    expect(hashRecoveryCode(lower)).toBe(expected)
    expect(hashRecoveryCode(noDashes)).toBe(expected)
    expect(hashRecoveryCode(spaced)).toBe(expected)
  })

  it('produces different hashes for different codes', () => {
    const [a, b] = generateRecoveryCodes(2)
    expect(hashRecoveryCode(a)).not.toBe(hashRecoveryCode(b))
  })

  it('normalizeRecoveryCode strips everything but hex digits and upper-cases', () => {
    expect(normalizeRecoveryCode(' ab12-cd34 ')).toBe('AB12CD34')
  })
})
