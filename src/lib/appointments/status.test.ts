import { describe, expect, it } from 'vitest'
import { computeDisplayStatus } from './status'

describe('computeDisplayStatus', () => {
  const now = new Date('2026-06-15T12:00:00Z')

  it('is "confirmed" when the stored status is confirmed and the appointment is still upcoming', () => {
    expect(computeDisplayStatus('confirmed', '2026-06-20T10:00:00Z', now)).toBe('confirmed')
  })

  it('is "completed" when the stored status is confirmed but end_at has passed', () => {
    expect(computeDisplayStatus('confirmed', '2026-06-10T10:00:00Z', now)).toBe('completed')
  })

  it('is "completed" at the exact boundary (end_at equal to now)', () => {
    expect(computeDisplayStatus('confirmed', now.toISOString(), now)).toBe('completed')
  })

  it('passes through "cancelled" regardless of timing', () => {
    expect(computeDisplayStatus('cancelled', '2026-06-20T10:00:00Z', now)).toBe('cancelled')
    expect(computeDisplayStatus('cancelled', '2026-06-01T10:00:00Z', now)).toBe('cancelled')
  })

  it('passes through "rescheduled" regardless of timing', () => {
    expect(computeDisplayStatus('rescheduled', '2026-06-20T10:00:00Z', now)).toBe('rescheduled')
    expect(computeDisplayStatus('rescheduled', '2026-06-01T10:00:00Z', now)).toBe('rescheduled')
  })
})
