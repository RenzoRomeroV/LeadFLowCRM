import { describe, expect, it } from 'vitest'
import { normalizeTimezone } from './normalize-timezone'

describe('normalizeTimezone', () => {
  it('returns the canonical IANA name unchanged', () => {
    expect(normalizeTimezone('America/Lima')).toBe('America/Lima')
  })

  it('resolves a differently-cased name to the canonical spelling', () => {
    expect(normalizeTimezone('america/lima')).toBe('America/Lima')
  })

  it('resolves a legacy alias to its canonical name', () => {
    // US/Eastern is a long-standing tzdata backward-compatibility alias.
    expect(normalizeTimezone('US/Eastern')).toBe('America/New_York')
  })
})
