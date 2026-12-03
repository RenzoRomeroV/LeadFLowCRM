import { describe, expect, it } from 'vitest'
import { validateAvailability } from './validate-availability'

function valid(overrides: Partial<Parameters<typeof validateAvailability>[0]> = {}) {
  return {
    timezone: 'America/Lima',
    workDays: [0, 1, 2, 3, 4],
    openTime: '09:00',
    closeTime: '18:00',
    slotDurationMinutes: 30,
    ...overrides,
  }
}

describe('validateAvailability', () => {
  it('accepts a well-formed schedule', () => {
    expect(validateAvailability(valid())).toEqual({ valid: true })
  })

  it('rejects an empty timezone', () => {
    expect(validateAvailability(valid({ timezone: '' }))).toEqual({
      valid: false,
      error: 'timezoneRequired',
    })
  })

  it('rejects an unrecognized IANA timezone', () => {
    expect(validateAvailability(valid({ timezone: 'Not/ARealZone' }))).toEqual({
      valid: false,
      error: 'timezoneInvalid',
    })
  })

  it('rejects an empty work-days list', () => {
    expect(validateAvailability(valid({ workDays: [] }))).toEqual({
      valid: false,
      error: 'workDaysRequired',
    })
  })

  it('rejects a work day outside 0-6', () => {
    expect(validateAvailability(valid({ workDays: [0, 7] }))).toEqual({
      valid: false,
      error: 'workDaysInvalid',
    })
  })

  it('rejects a duplicate work day', () => {
    expect(validateAvailability(valid({ workDays: [0, 0, 1] }))).toEqual({
      valid: false,
      error: 'workDaysInvalid',
    })
  })

  it('rejects a malformed time string', () => {
    expect(validateAvailability(valid({ openTime: '9am' }))).toEqual({
      valid: false,
      error: 'timeInvalid',
    })
  })

  it('rejects closeTime not after openTime', () => {
    expect(validateAvailability(valid({ openTime: '18:00', closeTime: '18:00' }))).toEqual({
      valid: false,
      error: 'closeAfterOpen',
    })
    expect(validateAvailability(valid({ openTime: '18:00', closeTime: '09:00' }))).toEqual({
      valid: false,
      error: 'closeAfterOpen',
    })
  })

  it('rejects a non-positive slot duration', () => {
    expect(validateAvailability(valid({ slotDurationMinutes: 0 }))).toEqual({
      valid: false,
      error: 'slotDurationPositive',
    })
    expect(validateAvailability(valid({ slotDurationMinutes: -5 }))).toEqual({
      valid: false,
      error: 'slotDurationPositive',
    })
  })

  it('rejects a non-integer slot duration (the column is INTEGER)', () => {
    expect(validateAvailability(valid({ slotDurationMinutes: 30.5 }))).toEqual({
      valid: false,
      error: 'slotDurationInteger',
    })
  })

  it('rejects a non-integer work day (the column is INTEGER[])', () => {
    expect(validateAvailability(valid({ workDays: [0, 1.5] }))).toEqual({
      valid: false,
      error: 'workDaysInvalid',
    })
  })
})
