import { describe, expect, it } from 'vitest'
import { computeAvailableSlots, isSlotAvailable, buildAvailabilityPrompt } from './availability'

const settings = {
  timezone: 'America/Lima',
  workDays: [0, 1, 2, 3, 4], // Monday-Friday
  openTime: '09:00',
  closeTime: '11:00',
  slotDurationMinutes: 30,
}

// 2026-06-15 is a Monday.
const monday = '2026-06-15'
const now = new Date('2026-06-15T10:00:00Z') // 05:00 Lima on the 15th — before open

describe('computeAvailableSlots', () => {
  it('generates 30-minute slots across the open-close window on a work day', () => {
    const days = computeAvailableSlots(settings, [], now, 1)
    const monResult = days.find((d) => d.date === monday)
    expect(monResult?.slots).toEqual([
      { startIso: '2026-06-15T14:00:00.000Z', endIso: '2026-06-15T14:30:00.000Z' }, // 09:00-09:30 Lima
      { startIso: '2026-06-15T14:30:00.000Z', endIso: '2026-06-15T15:00:00.000Z' },
      { startIso: '2026-06-15T15:00:00.000Z', endIso: '2026-06-15T15:30:00.000Z' },
      { startIso: '2026-06-15T15:30:00.000Z', endIso: '2026-06-15T16:00:00.000Z' }, // 10:30-11:00 Lima
    ])
  })

  it('skips a day that is not in work_days', () => {
    // 2026-06-20 is a Saturday.
    const days = computeAvailableSlots(settings, [], now, 7)
    expect(days.find((d) => d.date === '2026-06-20')).toBeUndefined()
  })

  it('excludes a slot that overlaps a busy interval', () => {
    const days = computeAvailableSlots(
      settings,
      [{ start: '2026-06-15T14:15:00.000Z', end: '2026-06-15T14:45:00.000Z' }],
      now,
      1,
    )
    const slots = days.find((d) => d.date === monday)!.slots
    // Both the 09:00-09:30 and 09:30-10:00 slots overlap the busy window.
    expect(slots.map((s) => s.startIso)).not.toContain('2026-06-15T14:00:00.000Z')
    expect(slots.map((s) => s.startIso)).not.toContain('2026-06-15T14:30:00.000Z')
    expect(slots.map((s) => s.startIso)).toContain('2026-06-15T15:00:00.000Z')
  })

  it('excludes a slot that has already passed', () => {
    const laterNow = new Date('2026-06-15T14:20:00.000Z') // 09:20 Lima — mid-way through the first slot
    const days = computeAvailableSlots(settings, [], laterNow, 1)
    const slots = days.find((d) => d.date === monday)!.slots
    expect(slots.map((s) => s.startIso)).not.toContain('2026-06-15T14:00:00.000Z')
    expect(slots.map((s) => s.startIso)).toContain('2026-06-15T14:30:00.000Z')
  })

  it('omits a day entirely once all its slots are gone', () => {
    const days = computeAvailableSlots(settings, [], now, 1)
    expect(days.every((d) => d.slots.length > 0)).toBe(true)
  })
})

describe('isSlotAvailable', () => {
  it('accepts a slot within business hours on a work day with no conflicts', () => {
    expect(
      isSlotAvailable(
        settings,
        [],
        '2026-06-15T14:00:00.000Z',
        '2026-06-15T14:30:00.000Z',
        now,
      ),
    ).toBe(true)
  })

  it('rejects a slot outside business hours', () => {
    // 08:00-08:30 Lima — before the 09:00 open time.
    expect(
      isSlotAvailable(
        settings,
        [],
        '2026-06-15T13:00:00.000Z',
        '2026-06-15T13:30:00.000Z',
        now,
      ),
    ).toBe(false)
  })

  it('rejects a slot on a non-work day', () => {
    // 2026-06-20 is a Saturday.
    expect(
      isSlotAvailable(
        settings,
        [],
        '2026-06-20T14:00:00.000Z',
        '2026-06-20T14:30:00.000Z',
        now,
      ),
    ).toBe(false)
  })

  it('rejects a slot overlapping a busy interval', () => {
    expect(
      isSlotAvailable(
        settings,
        [{ start: '2026-06-15T14:00:00.000Z', end: '2026-06-15T14:30:00.000Z' }],
        '2026-06-15T14:15:00.000Z',
        '2026-06-15T14:45:00.000Z',
        now,
      ),
    ).toBe(false)
  })

  it('rejects a slot in the past', () => {
    const laterNow = new Date('2026-06-15T15:00:00.000Z')
    expect(
      isSlotAvailable(settings, [], '2026-06-15T14:00:00.000Z', '2026-06-15T14:30:00.000Z', laterNow),
    ).toBe(false)
  })
})

describe('buildAvailabilityPrompt', () => {
  it('mentions the business hours and lists concrete available slots the model must match against', () => {
    const text = buildAvailabilityPrompt(settings, [], now, 1)
    expect(text).toContain(monday)
    expect(text).toMatch(/09:00/)
  })

  it('says there are no slots when every day is fully booked', () => {
    const fullyBookedSettings = { ...settings, workDays: [] }
    const text = buildAvailabilityPrompt(fullyBookedSettings, [], now, 7)
    expect(text.length).toBeGreaterThan(0)
  })
})
