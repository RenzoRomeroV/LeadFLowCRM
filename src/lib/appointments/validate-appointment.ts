export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface AppointmentInput {
  clientName: string
  clientEmail: string
  startAt: string
  durationMinutes: number
}

export type ValidateResult = { valid: true } | { valid: false; error: string }

export function validateAppointment(input: AppointmentInput): ValidateResult {
  if (!input.clientName.trim()) {
    return { valid: false, error: 'nameRequired' }
  }
  if (!input.clientEmail.trim()) {
    return { valid: false, error: 'emailRequired' }
  }
  if (!EMAIL_RE.test(input.clientEmail.trim())) {
    return { valid: false, error: 'emailInvalid' }
  }
  if (Number.isNaN(new Date(input.startAt).getTime())) {
    return { valid: false, error: 'startAtInvalid' }
  }
  if (input.durationMinutes <= 0) {
    return { valid: false, error: 'durationPositive' }
  }
  return { valid: true }
}

export function validateReason(reason: string | undefined): ValidateResult {
  if (!reason || !reason.trim()) {
    return { valid: false, error: 'reasonRequired' }
  }
  return { valid: true }
}
