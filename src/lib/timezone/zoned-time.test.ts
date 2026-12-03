import { describe, expect, it } from 'vitest'
import { zonedTimeToUtc, getTimezoneOffsetMinutes } from './zoned-time'

describe('getTimezoneOffsetMinutes', () => {
  it('returns -300 for America/Lima (UTC-5, no DST)', () => {
    const offset = getTimezoneOffsetMinutes('America/Lima', new Date('2026-06-15T12:00:00Z'))
    expect(offset).toBe(-300)
  })

  it('returns 0 for UTC', () => {
    const offset = getTimezoneOffsetMinutes('UTC', new Date('2026-06-15T12:00:00Z'))
    expect(offset).toBe(0)
  })
})

describe('zonedTimeToUtc', () => {
  it('converts a Lima wall-clock time to the correct UTC instant', () => {
    // 09:00 in America/Lima (UTC-5) is 14:00 UTC.
    const result = zonedTimeToUtc('2026-06-15', '09:00', 'America/Lima')
    expect(result.toISOString()).toBe('2026-06-15T14:00:00.000Z')
  })

  it('round-trips through midnight correctly', () => {
    // 23:30 in America/Lima on the 15th is 04:30 UTC on the 16th.
    const result = zonedTimeToUtc('2026-06-15', '23:30', 'America/Lima')
    expect(result.toISOString()).toBe('2026-06-16T04:30:00.000Z')
  })

  it('is a no-op (UTC in, UTC out) for the UTC timezone', () => {
    const result = zonedTimeToUtc('2026-06-15', '09:00', 'UTC')
    expect(result.toISOString()).toBe('2026-06-15T09:00:00.000Z')
  })
})
