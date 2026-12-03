export interface AvailabilityInput {
  timezone: string
  workDays: number[]
  openTime: string
  closeTime: string
  slotDurationMinutes: number
}

export type ValidateAvailabilityResult = { valid: true } | { valid: false; error: string }

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz })
    return true
  } catch {
    return false
  }
}

function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

export function validateAvailability(input: AvailabilityInput): ValidateAvailabilityResult {
  if (!input.timezone.trim()) {
    return { valid: false, error: 'timezoneRequired' }
  }
  if (!isValidTimezone(input.timezone)) {
    return { valid: false, error: 'timezoneInvalid' }
  }
  if (input.workDays.length === 0) {
    return { valid: false, error: 'workDaysRequired' }
  }
  const uniqueDays = new Set(input.workDays)
  if (
    uniqueDays.size !== input.workDays.length ||
    input.workDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
  ) {
    return { valid: false, error: 'workDaysInvalid' }
  }
  if (!TIME_RE.test(input.openTime) || !TIME_RE.test(input.closeTime)) {
    return { valid: false, error: 'timeInvalid' }
  }
  if (timeToMinutes(input.closeTime) <= timeToMinutes(input.openTime)) {
    return { valid: false, error: 'closeAfterOpen' }
  }
  if (input.slotDurationMinutes <= 0) {
    return { valid: false, error: 'slotDurationPositive' }
  }
  if (!Number.isInteger(input.slotDurationMinutes)) {
    return { valid: false, error: 'slotDurationInteger' }
  }
  return { valid: true }
}
