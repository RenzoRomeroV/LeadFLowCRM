import { describe, expect, it } from 'vitest'

import { seriesKeyLabel, seriesKeyToUtcDate } from './format'

describe('series key labels (property time zone, never the viewer time zone)', () => {
  it('labels the 00 hour as midnight, not 5:00', () => {
    expect(seriesKeyLabel('2026-11-30T00', 'hour', 'es')).toMatch(/^0?0:00$/)
    expect(seriesKeyLabel('2026-11-30T00', 'hour', 'en')).toMatch(/^0?0:00$/)
  })

  it('keeps hour 23 as 23', () => {
    expect(seriesKeyLabel('2026-11-30T23', 'hour', 'es')).toBe('23:00')
  })

  it('does not drift for any hour', () => {
    for (let h = 0; h < 24; h++) {
      const key = `2026-11-30T${String(h).padStart(2, '0')}`
      expect(seriesKeyToUtcDate(key).getUTCHours()).toBe(h)
      expect(Number(seriesKeyLabel(key, 'hour', 'es').split(':')[0])).toBe(h)
    }
  })

  it('formats a day key without shifting the date', () => {
    expect(seriesKeyLabel('2026-11-30', 'day', 'en')).toContain('30')
    expect(seriesKeyLabel('2026-12-01', 'day', 'en')).toContain('1')
  })

  it('long labels include the hour for hourly series', () => {
    expect(seriesKeyLabel('2026-11-30T00', 'hour', 'es', true)).toMatch(/0?0:00/)
  })
})
