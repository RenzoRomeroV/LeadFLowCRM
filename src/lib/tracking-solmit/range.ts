import { zonedTimeToUtc } from '@/lib/timezone/zoned-time'

import type { DateRangeYmd, Granularity, ResolvedRange } from './types'

/** GA4 property timezone and the boss's — every range is a Lima calendar range. */
export const TRACKING_TZ = 'America/Lima'
export const MAX_RANGE_DAYS = 365
export const DEFAULT_RANGE_DAYS = 30

const YMD = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

export function limaToday(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TRACKING_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function ymdToUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function isValidYmd(value: string | null | undefined): value is string {
  if (!value || !YMD.test(value)) return false
  const ms = ymdToUtcMs(value)
  return new Date(ms).toISOString().slice(0, 10) === value
}

export function addDays(ymd: string, n: number): string {
  return new Date(ymdToUtcMs(ymd) + n * DAY_MS).toISOString().slice(0, 10)
}

export function daysInclusive(from: string, to: string): number {
  return Math.round((ymdToUtcMs(to) - ymdToUtcMs(from)) / DAY_MS) + 1
}

export type RangeError = 'invalid_date' | 'from_after_to' | 'too_long' | 'future'
export type RangeResult = { ok: true; range: ResolvedRange } | { ok: false; error: RangeError }

export function resolveRange(
  from: string | null | undefined,
  to: string | null | undefined,
  now: Date = new Date(),
): RangeResult {
  const today = limaToday(now)
  if (!from && !to) {
    return {
      ok: true,
      range: { from: addDays(today, -(DEFAULT_RANGE_DAYS - 1)), to: today, days: DEFAULT_RANGE_DAYS },
    }
  }
  if (!isValidYmd(from) || !isValidYmd(to)) return { ok: false, error: 'invalid_date' }
  if (from > to) return { ok: false, error: 'from_after_to' }
  if (to > today) return { ok: false, error: 'future' }
  const days = daysInclusive(from, to)
  if (days > MAX_RANGE_DAYS) return { ok: false, error: 'too_long' }
  return { ok: true, range: { from, to, days } }
}

/** The equal-length period that ends the day before `range` starts. */
export function previousRange(range: ResolvedRange): ResolvedRange {
  const to = addDays(range.from, -1)
  return { from: addDays(to, -(range.days - 1)), to, days: range.days }
}

/** Half-open UTC interval [from 00:00 Lima, to+1 00:00 Lima) for timestamptz queries. */
export function rangeToUtcBounds(range: DateRangeYmd): { startIso: string; endIso: string } {
  return {
    startIso: zonedTimeToUtc(range.from, '00:00', TRACKING_TZ).toISOString(),
    endIso: zonedTimeToUtc(addDays(range.to, 1), '00:00', TRACKING_TZ).toISOString(),
  }
}

export function granularityFor(range: ResolvedRange): Granularity {
  return range.days === 1 ? 'hour' : 'day'
}

export type RangePreset = 'today' | '7' | '30' | '90'
export const RANGE_PRESETS: RangePreset[] = ['today', '7', '30', '90']

/** Header presets → inclusive range ending `today` (a Lima `YYYY-MM-DD`). */
export function presetRange(preset: RangePreset, today: string): DateRangeYmd {
  const days = preset === 'today' ? 1 : Number(preset)
  return { from: addDays(today, -(days - 1)), to: today }
}
