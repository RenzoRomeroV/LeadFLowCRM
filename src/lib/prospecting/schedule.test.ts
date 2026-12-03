import { describe, expect, it } from 'vitest'
import { DEFAULT_PACING, isWithinWindow, startOfLocalDay } from './schedule'

const lima = { ...DEFAULT_PACING }

describe('isWithinWindow (America/Lima, UTC−5, server in UTC)', () => {
  it('opens at 09:00 and closes at 18:00 local, Monday to Saturday', () => {
    expect(isWithinWindow(lima, new Date('2026-12-02T13:59:00Z'))).toBe(false) // Wed 08:59
    expect(isWithinWindow(lima, new Date('2026-12-02T14:00:00Z'))).toBe(true) // Wed 09:00
    expect(isWithinWindow(lima, new Date('2026-12-02T22:59:00Z'))).toBe(true) // Wed 17:59
    expect(isWithinWindow(lima, new Date('2026-12-02T23:00:00Z'))).toBe(false) // Wed 18:00
    expect(isWithinWindow(lima, new Date('2026-12-05T15:00:00Z'))).toBe(true) // Sat 10:00
    expect(isWithinWindow(lima, new Date('2026-12-06T15:00:00Z'))).toBe(false) // Sun 10:00
  })

  it('uses the local day, not the UTC day, near midnight', () => {
    // Sun 00:30 UTC = Sat 19:30 Lima → outside by hour, and Sat is allowed.
    expect(isWithinWindow({ ...lima, window_end: '20:00' }, new Date('2026-12-06T00:30:00Z'))).toBe(true)
  })

  it('accepts the database time format (HH:MM:SS)', () => {
    expect(isWithinWindow({ ...lima, window_start: '09:00:00', window_end: '18:00:00' }, new Date('2026-12-02T14:00:00Z'))).toBe(true)
  })
})

describe('startOfLocalDay', () => {
  it('is local midnight as a UTC instant', () => {
    expect(startOfLocalDay('America/Lima', new Date('2026-12-02T03:00:00Z')).toISOString()).toBe('2026-12-01T05:00:00.000Z')
    expect(startOfLocalDay('America/Lima', new Date('2026-12-02T15:00:00Z')).toISOString()).toBe('2026-12-02T05:00:00.000Z')
  })
})
