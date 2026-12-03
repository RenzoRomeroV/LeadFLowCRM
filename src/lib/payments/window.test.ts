import { describe, it, expect } from 'vitest'
import { isWithinCustomerWindow } from './window'

describe('isWithinCustomerWindow', () => {
  it('open within 24h, closed after, closed when null', () => {
    const now = new Date('2026-11-29T12:00:00Z')
    expect(isWithinCustomerWindow('2026-11-29T00:00:00Z', now)).toBe(true)
    expect(isWithinCustomerWindow('2026-11-28T12:00:01Z', now)).toBe(true)
    expect(isWithinCustomerWindow('2026-11-28T12:00:00Z', now)).toBe(false)
    expect(isWithinCustomerWindow('2026-11-27T00:00:00Z', now)).toBe(false)
    expect(isWithinCustomerWindow(null, now)).toBe(false)
  })
})
