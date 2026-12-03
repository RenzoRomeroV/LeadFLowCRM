/**
 * Dependency-free IANA timezone conversion (RQ2026-1002 Fase D's
 * availability computation needs this to turn the business's local
 * open/close hours into real UTC instants, and vice versa). Uses the
 * standard `Intl`-based offset trick rather than a date-tz library —
 * matches this project's existing style (see
 * src/lib/google-calendar/normalize-timezone.ts).
 */

/** The UTC offset (in minutes, e.g. -300 for UTC-5) of `timeZone` at
 *  the instant `date` represents. */
export function getTimezoneOffsetMinutes(timeZone: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts = dtf.formatToParts(date)
  const map: Record<string, string> = {}
  for (const part of parts) map[part.type] = part.value
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second),
  )
  return Math.round((asUtc - date.getTime()) / 60_000)
}

/**
 * Convert a wall-clock date+time in `timeZone` to the UTC instant it
 * represents. One-pass correction (compute the offset at the naive
 * guess, then re-apply it) — accurate except in the rare case of a
 * slot that falls exactly inside a DST transition gap, which this
 * feature doesn't need to handle precisely (a missed/duplicated hour
 * on a transition day is an acceptable edge case here, not a
 * correctness-critical path).
 */
export function zonedTimeToUtc(dateStr: string, timeStr: string, timeZone: string): Date {
  const naiveUtc = new Date(`${dateStr}T${timeStr}:00Z`)
  const offsetMinutes = getTimezoneOffsetMinutes(timeZone, naiveUtc)
  return new Date(naiveUtc.getTime() - offsetMinutes * 60_000)
}
