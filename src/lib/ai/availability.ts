import { zonedTimeToUtc, getTimezoneOffsetMinutes } from '@/lib/timezone/zoned-time'
import type { BusyInterval } from '@/lib/google-calendar/google-api'

export type { BusyInterval }

export interface AvailabilitySettings {
  timezone: string
  /** 0=Monday .. 6=Sunday. */
  workDays: number[]
  openTime: string
  closeTime: string
  slotDurationMinutes: number
}

export interface Slot {
  startIso: string
  endIso: string
}

export interface DaySlots {
  /** YYYY-MM-DD, in the business's timezone. */
  date: string
  slots: Slot[]
}

function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function overlapsAny(startMs: number, endMs: number, busy: BusyInterval[]): boolean {
  return busy.some((b) => {
    const busyStart = new Date(b.start).getTime()
    const busyEnd = new Date(b.end).getTime()
    return startMs < busyEnd && endMs > busyStart
  })
}

/** `now`'s calendar date in the business's own timezone, as YYYY-MM-DD. */
function zonedDateString(timeZone: string, instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(instant)
}

/**
 * Enumerate bookable slots over the next `daysAhead` days (today
 * included), in the business's own timezone, skipping non-work days,
 * past slots, and anything overlapping a busy interval (from Google's
 * freebusy query). No stored slots table — computed fresh every time,
 * matching LeadFlow's own approach.
 */
export function computeAvailableSlots(
  settings: AvailabilitySettings,
  busy: BusyInterval[],
  now: Date,
  daysAhead = 7,
): DaySlots[] {
  const days: DaySlots[] = []
  const todayStr = zonedDateString(settings.timezone, now)
  const todayUtcMidnight = new Date(`${todayStr}T00:00:00Z`)

  const openMinutes = timeToMinutes(settings.openTime)
  const closeMinutes = timeToMinutes(settings.closeTime)
  const nowMs = now.getTime()

  for (let i = 0; i < daysAhead; i++) {
    const dateObj = new Date(todayUtcMidnight)
    dateObj.setUTCDate(dateObj.getUTCDate() + i)
    const dateStr = dateObj.toISOString().slice(0, 10)
    // getUTCDay(): 0=Sunday..6=Saturday — shift to 0=Monday..6=Sunday.
    const weekday = (dateObj.getUTCDay() + 6) % 7
    if (!settings.workDays.includes(weekday)) continue

    const slots: Slot[] = []
    for (
      let cursor = openMinutes;
      cursor + settings.slotDurationMinutes <= closeMinutes;
      cursor += settings.slotDurationMinutes
    ) {
      const startUtc = zonedTimeToUtc(dateStr, minutesToTime(cursor), settings.timezone)
      const endUtc = zonedTimeToUtc(
        dateStr,
        minutesToTime(cursor + settings.slotDurationMinutes),
        settings.timezone,
      )
      if (startUtc.getTime() <= nowMs) continue
      if (overlapsAny(startUtc.getTime(), endUtc.getTime(), busy)) continue
      slots.push({ startIso: startUtc.toISOString(), endIso: endUtc.toISOString() })
    }
    if (slots.length > 0) days.push({ date: dateStr, slots })
  }
  return days
}

/**
 * Validate a SPECIFIC proposed slot (the model's chosen start/end)
 * independently of `computeAvailableSlots`'s grid — the model isn't
 * required to land exactly on a generated slot boundary, just within
 * business hours, on a work day, in the future, and conflict-free.
 * Used as the pre-proposal check and again at actual confirmation
 * time (an anti-race double-check, same idea as LeadFlow's).
 */
export function isSlotAvailable(
  settings: AvailabilitySettings,
  busy: BusyInterval[],
  startIso: string,
  endIso: string,
  now: Date,
): boolean {
  const start = new Date(startIso)
  const end = new Date(endIso)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false
  if (end.getTime() <= start.getTime()) return false
  if (start.getTime() <= now.getTime()) return false

  const offsetMinutes = getTimezoneOffsetMinutes(settings.timezone, start)
  const localStartMinutesOfDay =
    ((start.getTime() / 60_000 + offsetMinutes) % 1440 + 1440) % 1440
  const localEndMinutesOfDay = localStartMinutesOfDay + (end.getTime() - start.getTime()) / 60_000

  const localDateStr = zonedDateString(settings.timezone, start)
  const weekday = (new Date(`${localDateStr}T00:00:00Z`).getUTCDay() + 6) % 7
  if (!settings.workDays.includes(weekday)) return false

  if (localStartMinutesOfDay < timeToMinutes(settings.openTime)) return false
  if (localEndMinutesOfDay > timeToMinutes(settings.closeTime)) return false

  if (overlapsAny(start.getTime(), end.getTime(), busy)) return false

  return true
}

/**
 * Text injected into the system prompt (mirroring LeadFlow's approach:
 * availability is precomputed and given to the model as TEXT, not a
 * live "check_availability" tool call) — a recurring-hours sentence
 * plus an exact per-day slot list the model must pick from rather than
 * invent.
 */
export function buildAvailabilityPrompt(
  settings: AvailabilitySettings,
  busy: BusyInterval[],
  now: Date,
  daysAhead = 7,
): string {
  const days = computeAvailableSlots(settings, busy, now, daysAhead)
  const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  const workDayNames = settings.workDays
    .slice()
    .sort((a, b) => a - b)
    .map((d) => dayNames[d])
    .join(', ')

  const parts = [
    `Business hours: ${workDayNames}, ${settings.openTime}-${settings.closeTime} (${settings.timezone}), ${settings.slotDurationMinutes}-minute appointments.`,
  ]

  if (days.length === 0) {
    parts.push('There are no available slots in the next few days.')
  } else {
    parts.push('Exact available slots you may offer (do not invent any time not listed here):')
    for (const day of days) {
      const times = day.slots
        .map((s) =>
          new Intl.DateTimeFormat('en-GB', {
            timeZone: settings.timezone,
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          }).format(new Date(s.startIso)),
        )
        .join(', ')
      parts.push(`${day.date}: ${times}`)
    }
  }

  return parts.join('\n')
}
