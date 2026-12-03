import { describe, expect, it } from 'vitest'
import {
  combineLocalDateTime,
  toLocalDateInputValue,
  toLocalTimeInputValue,
} from './local-datetime'

describe('toLocalDateInputValue', () => {
  it('formats a date as YYYY-MM-DD in local time', () => {
    expect(toLocalDateInputValue(new Date(2026, 0, 15, 18, 30))).toBe('2026-01-15')
  })

  it('pads single-digit month and day', () => {
    expect(toLocalDateInputValue(new Date(2026, 8, 5, 0, 0))).toBe('2026-09-05')
  })
})

describe('toLocalTimeInputValue', () => {
  it('formats a time as HH:MM in local time', () => {
    expect(toLocalTimeInputValue(new Date(2026, 0, 15, 18, 30))).toBe('18:30')
  })

  it('pads single-digit hour and minute', () => {
    expect(toLocalTimeInputValue(new Date(2026, 0, 15, 5, 7))).toBe('05:07')
  })
})

describe('combineLocalDateTime', () => {
  it('builds a Date from local date + time input values, round-tripping exactly', () => {
    const d = combineLocalDateTime('2026-01-15', '18:30')
    expect(d.getFullYear()).toBe(2026)
    expect(d.getMonth()).toBe(0)
    expect(d.getDate()).toBe(15)
    expect(d.getHours()).toBe(18)
    expect(d.getMinutes()).toBe(30)
  })

  it('round-trips with toLocalDateInputValue/toLocalTimeInputValue', () => {
    const original = new Date(2026, 5, 3, 9, 45)
    const date = toLocalDateInputValue(original)
    const time = toLocalTimeInputValue(original)
    const rebuilt = combineLocalDateTime(date, time)
    expect(rebuilt.getTime()).toBe(new Date(2026, 5, 3, 9, 45, 0, 0).getTime())
  })

  it('defaults to 00:00 when time is empty', () => {
    const d = combineLocalDateTime('2026-01-15', '')
    expect(d.getHours()).toBe(0)
    expect(d.getMinutes()).toBe(0)
  })
})
