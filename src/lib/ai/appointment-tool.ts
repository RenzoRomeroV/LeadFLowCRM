import type { ToolDefinition } from './types'
import { EMAIL_RE } from '@/lib/appointments/validate-appointment'

export const BOOK_APPOINTMENT_TOOL_NAME = 'book_appointment'

/**
 * The chatbot's appointment-booking tool (RQ2026-1002 Fase D) —
 * mirrors LeadFlow's `book_appointment`: calling it does NOT book
 * anything yet. It only proposes a slot, which the caller then
 * validates against the real-time availability and sends to the
 * customer as WhatsApp confirm/change buttons — the actual Google
 * Calendar event is only created once the customer taps "Confirmar
 * asistencia". This two-step design was deliberately kept (confirmed
 * with the user) after LeadFlow added it following a real incident
 * where the model booked a slot the customer hadn't actually agreed to.
 */
export const BOOK_APPOINTMENT_TOOL: ToolDefinition = {
  name: BOOK_APPOINTMENT_TOOL_NAME,
  description:
    'Propose booking an appointment once the customer has given their name, email, and picked a date+time from the ' +
    'exact available slots listed in this conversation\'s business-hours context (never invent a time not listed ' +
    'there), plus a short reason for the visit. This only PROPOSES the appointment for the customer to confirm — it ' +
    'does not book it yet.',
  parameters: {
    type: 'object',
    properties: {
      client_name: { type: 'string', description: "The customer's full name." },
      client_email: { type: 'string', description: "The customer's email address, to send the invite to." },
      date: { type: 'string', description: 'YYYY-MM-DD — must be one of the dates listed as available.' },
      time: { type: 'string', description: 'HH:MM (24h) — must be one of the times listed for that date.' },
      reason: { type: 'string', description: 'A short reason for the appointment.' },
    },
    required: ['client_name', 'client_email', 'date', 'time', 'reason'],
  },
}

export interface ParsedBookAppointmentArgs {
  clientName: string
  clientEmail: string
  date: string
  time: string
  reason: string
}

/** Validates the model's tool-call arguments came through as non-empty
 *  strings for every required field. Returns null (never throws) on
 *  anything malformed — the model can and does send garbage sometimes. */
export function parseBookAppointmentArgs(args: Record<string, unknown>): ParsedBookAppointmentArgs | null {
  const clientName = typeof args.client_name === 'string' ? args.client_name.trim() : ''
  const clientEmail = typeof args.client_email === 'string' ? args.client_email.trim() : ''
  const date = typeof args.date === 'string' ? args.date.trim() : ''
  const time = typeof args.time === 'string' ? args.time.trim() : ''
  const reason = typeof args.reason === 'string' ? args.reason.trim() : ''
  if (!clientName || !clientEmail || !date || !time || !reason) return null
  if (!EMAIL_RE.test(clientEmail)) return null
  return { clientName, clientEmail, date, time, reason }
}
