import { describe, expect, it } from 'vitest'
import { validateAppointment, validateReason } from './validate-appointment'

function valid(overrides: Partial<Parameters<typeof validateAppointment>[0]> = {}) {
  return {
    clientName: 'Juana Pérez',
    clientEmail: 'juana@example.com',
    startAt: '2026-06-20T15:00:00.000Z',
    durationMinutes: 30,
    ...overrides,
  }
}

describe('validateAppointment', () => {
  it('accepts a well-formed booking', () => {
    expect(validateAppointment(valid())).toEqual({ valid: true })
  })

  it('rejects an empty or whitespace-only client name', () => {
    expect(validateAppointment(valid({ clientName: '   ' }))).toEqual({
      valid: false,
      error: 'nameRequired',
    })
  })

  it('rejects an empty email', () => {
    expect(validateAppointment(valid({ clientEmail: '' }))).toEqual({
      valid: false,
      error: 'emailRequired',
    })
  })

  it('rejects a malformed email', () => {
    expect(validateAppointment(valid({ clientEmail: 'not-an-email' }))).toEqual({
      valid: false,
      error: 'emailInvalid',
    })
  })

  it('rejects an unparseable start date/time', () => {
    expect(validateAppointment(valid({ startAt: 'not-a-date' }))).toEqual({
      valid: false,
      error: 'startAtInvalid',
    })
  })

  it('rejects a non-positive duration', () => {
    expect(validateAppointment(valid({ durationMinutes: 0 }))).toEqual({
      valid: false,
      error: 'durationPositive',
    })
    expect(validateAppointment(valid({ durationMinutes: -15 }))).toEqual({
      valid: false,
      error: 'durationPositive',
    })
  })
})

describe('validateReason', () => {
  it('accepts a non-empty reason', () => {
    expect(validateReason('El cliente pidió cambiar el horario')).toEqual({ valid: true })
  })

  it('rejects an empty or whitespace-only reason', () => {
    expect(validateReason('')).toEqual({ valid: false, error: 'reasonRequired' })
    expect(validateReason('   ')).toEqual({ valid: false, error: 'reasonRequired' })
    expect(validateReason(undefined)).toEqual({ valid: false, error: 'reasonRequired' })
  })
})
