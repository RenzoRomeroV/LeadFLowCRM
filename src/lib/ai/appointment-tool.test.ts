import { describe, expect, it } from 'vitest'
import { BOOK_APPOINTMENT_TOOL, BOOK_APPOINTMENT_TOOL_NAME, parseBookAppointmentArgs } from './appointment-tool'

describe('BOOK_APPOINTMENT_TOOL', () => {
  it('requires all five fields', () => {
    expect(BOOK_APPOINTMENT_TOOL.name).toBe(BOOK_APPOINTMENT_TOOL_NAME)
    expect(BOOK_APPOINTMENT_TOOL.parameters.required).toEqual([
      'client_name',
      'client_email',
      'date',
      'time',
      'reason',
    ])
  })

  it('makes clear in its description that this only proposes, not books', () => {
    expect(BOOK_APPOINTMENT_TOOL.description.toLowerCase()).toMatch(/propos/)
  })
})

describe('parseBookAppointmentArgs', () => {
  it('parses well-formed arguments', () => {
    expect(
      parseBookAppointmentArgs({
        client_name: 'Juana Pérez',
        client_email: 'juana@example.com',
        date: '2026-06-20',
        time: '15:00',
        reason: 'Consulta inicial',
      }),
    ).toEqual({
      clientName: 'Juana Pérez',
      clientEmail: 'juana@example.com',
      date: '2026-06-20',
      time: '15:00',
      reason: 'Consulta inicial',
    })
  })

  it('returns null when a required field is missing', () => {
    expect(
      parseBookAppointmentArgs({
        client_name: 'Juana',
        client_email: 'juana@example.com',
        date: '2026-06-20',
        time: '15:00',
      }),
    ).toBeNull()
  })

  it('returns null when a field is empty/whitespace-only', () => {
    expect(
      parseBookAppointmentArgs({
        client_name: '   ',
        client_email: 'juana@example.com',
        date: '2026-06-20',
        time: '15:00',
        reason: 'x',
      }),
    ).toBeNull()
  })

  it('returns null when client_email is not a valid email address', () => {
    expect(
      parseBookAppointmentArgs({
        client_name: 'Juana',
        client_email: 'not-an-email',
        date: '2026-06-20',
        time: '15:00',
        reason: 'x',
      }),
    ).toBeNull()
  })

  it('returns null when a field has the wrong type', () => {
    expect(
      parseBookAppointmentArgs({
        client_name: 'Juana',
        client_email: 'juana@example.com',
        date: '2026-06-20',
        time: 1500,
        reason: 'x',
      }),
    ).toBeNull()
  })
})
