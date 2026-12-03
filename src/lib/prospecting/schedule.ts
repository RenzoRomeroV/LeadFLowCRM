/**
 * Sending window for the drip sender, evaluated in the account's timezone
 * (the server runs in UTC). Start inclusive, end exclusive; days are ISO
 * weekdays (Monday = 1 … Sunday = 7).
 */
export interface PacingSettings {
  interval_minutes: number
  daily_limit: number
  window_start: string
  window_end: string
  window_days: number[]
  timezone: string
}

export const DEFAULT_PACING: PacingSettings = {
  interval_minutes: 5,
  daily_limit: 30,
  window_start: '09:00',
  window_end: '18:00',
  window_days: [1, 2, 3, 4, 5, 6],
  timezone: 'America/Lima',
}

const WEEKDAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }

function localParts(timezone: string, now: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday: WEEKDAY[get('weekday')] ?? 0,
  }
}

/** "09:00" or "09:00:00" → minutes since midnight. */
function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

export function isWithinWindow(s: PacingSettings, now: Date): boolean {
  const p = localParts(s.timezone, now)
  if (!s.window_days.includes(p.weekday)) return false
  const minute = p.hour * 60 + p.minute
  return minute >= minutesOf(s.window_start) && minute < minutesOf(s.window_end)
}

/** Local midnight (today, in `timezone`) as a UTC instant. */
export function startOfLocalDay(timezone: string, now: Date): Date {
  const p = localParts(timezone, now)
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  const offsetMs = wallAsUtc - Math.floor(now.getTime() / 1000) * 1000
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - offsetMs)
}

/** Local first day of the month as a UTC instant (monthly Google cap). */
export function startOfLocalMonth(timezone: string, now: Date): Date {
  const p = localParts(timezone, now)
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  const offsetMs = wallAsUtc - Math.floor(now.getTime() / 1000) * 1000
  return new Date(Date.UTC(p.year, p.month - 1, 1) - offsetMs)
}
