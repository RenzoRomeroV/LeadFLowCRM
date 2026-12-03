export type StoredAppointmentStatus = 'confirmed' | 'cancelled' | 'rescheduled'
export type DisplayAppointmentStatus = 'confirmed' | 'completed' | 'cancelled' | 'rescheduled'

/**
 * "Completed" is never written to the DB — it's a display-only state
 * derived from a still-`confirmed` appointment whose end time has
 * already passed. Keeping it derived (rather than a stored status)
 * avoids needing a sweeper job just to flip a status once time goes
 * by; `cancelled`/`rescheduled` pass straight through since those are
 * real terminal states regardless of timing.
 */
export function computeDisplayStatus(
  status: StoredAppointmentStatus,
  endAt: string,
  now: Date = new Date(),
): DisplayAppointmentStatus {
  if (status === 'confirmed' && new Date(endAt).getTime() <= now.getTime()) {
    return 'completed'
  }
  return status
}
