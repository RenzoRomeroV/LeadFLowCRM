import { describe, expect, it } from 'vitest'

import {
  addDays,
  daysInclusive,
  granularityFor,
  presetRange,
  limaToday,
  previousRange,
  rangeToUtcBounds,
  resolveRange,
} from './range'

// 2026-11-30 03:00 UTC is still 2026-11-29 in Lima (UTC-5).
const LATE_NIGHT_LIMA = new Date('2026-11-30T03:00:00Z')
const NOON_LIMA = new Date('2026-11-30T17:00:00Z')

describe('limaToday', () => {
  it('uses the America/Lima calendar day, not UTC', () => {
    expect(limaToday(LATE_NIGHT_LIMA)).toBe('2026-11-29')
    expect(limaToday(NOON_LIMA)).toBe('2026-11-30')
  })
})

describe('addDays / daysInclusive', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(daysInclusive('2026-11-01', '2026-11-30')).toBe(30)
    expect(daysInclusive('2026-11-30', '2026-11-30')).toBe(1)
  })
})

describe('resolveRange', () => {
  it('defaults to the last 30 days ending today (Lima)', () => {
    expect(resolveRange(null, null, NOON_LIMA)).toEqual({
      ok: true,
      range: { from: '2026-11-01', to: '2026-11-30', days: 30 },
    })
  })

  it('accepts an explicit range', () => {
    expect(resolveRange('2026-11-24', '2026-11-30', NOON_LIMA)).toEqual({
      ok: true,
      range: { from: '2026-11-24', to: '2026-11-30', days: 7 },
    })
  })

  it.each([
    ['2026-11-1', '2026-11-30', 'invalid_date'],
    ['2026-02-30', '2026-03-01', 'invalid_date'],
    ['2026-11-01', null, 'invalid_date'],
    ['2026-11-30', '2026-11-01', 'from_after_to'],
    ['2025-11-29', '2026-11-30', 'too_long'],
    ['2026-11-30', '2026-12-01', 'future'],
  ])('rejects %s → %s as %s', (from, to, error) => {
    expect(resolveRange(from, to, NOON_LIMA)).toEqual({ ok: false, error })
  })

  it('allows exactly 365 days', () => {
    const r = resolveRange('2025-12-01', '2026-11-30', NOON_LIMA)
    expect(r).toMatchObject({ ok: true, range: { days: 365 } })
  })
})

describe('previousRange', () => {
  it('is the equal-length period right before', () => {
    expect(previousRange({ from: '2026-11-01', to: '2026-11-30', days: 30 })).toEqual({
      from: '2026-10-02',
      to: '2026-10-31',
      days: 30,
    })
    expect(previousRange({ from: '2026-11-30', to: '2026-11-30', days: 1 })).toEqual({
      from: '2026-11-29',
      to: '2026-11-29',
      days: 1,
    })
  })
})

describe('rangeToUtcBounds', () => {
  it('covers whole Lima days as a half-open UTC interval', () => {
    expect(rangeToUtcBounds({ from: '2026-11-01', to: '2026-11-30' })).toEqual({
      startIso: '2026-11-01T05:00:00.000Z',
      endIso: '2026-12-01T05:00:00.000Z',
    })
  })
})

describe('granularityFor', () => {
  it('uses hours for a single day and days otherwise', () => {
    expect(granularityFor({ from: 'a', to: 'a', days: 1 })).toBe('hour')
    expect(granularityFor({ from: 'a', to: 'b', days: 2 })).toBe('day')
  })
})

describe('presetRange', () => {
  it('maps the header presets to inclusive Lima ranges ending today', () => {
    expect(presetRange('today', '2026-11-30')).toEqual({ from: '2026-11-30', to: '2026-11-30' })
    expect(presetRange('7', '2026-11-30')).toEqual({ from: '2026-11-24', to: '2026-11-30' })
    expect(presetRange('30', '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(presetRange('90', '2026-11-30')).toEqual({ from: '2026-09-02', to: '2026-11-30' })
  })
})
