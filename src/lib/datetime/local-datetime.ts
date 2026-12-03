/**
 * Local-time (not UTC) date/time helpers for the Publicidad wizard's
 * schedule step. `Date#toISOString()` is UTC, so slicing it for a
 * `<input type="date">`/`<input type="time">` value drifts by the
 * viewer's UTC offset on every load — a post scheduled for 18:00 in
 * Lima (UTC-5) would reopen showing 23:00, and re-saving it would shift
 * it another 5 hours. These use the local getters instead, so the value
 * shown always matches the value that was set.
 */

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function toLocalDateInputValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function toLocalTimeInputValue(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** Inverse of the two functions above: builds a `Date` from a
 *  `YYYY-MM-DD` date input value and an `HH:MM` time input value,
 *  interpreted in the viewer's local time zone (never UTC). */
export function combineLocalDateTime(date: string, time: string): Date {
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = (time || '00:00').split(':').map(Number)
  return new Date(year, (month || 1) - 1, day || 1, hours || 0, minutes || 0, 0, 0)
}
