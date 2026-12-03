import { describe, it, expect } from 'vitest'
import { createLatestGate } from './latest-gate'

describe('createLatestGate', () => {
  it('only the most recent request is current', () => {
    const gate = createLatestGate()
    const a = gate.next()
    expect(gate.isCurrent(a)).toBe(true)
    const b = gate.next()
    expect(gate.isCurrent(a)).toBe(false)
    expect(gate.isCurrent(b)).toBe(true)
  })
  it('a reload started before an act is stale once the act starts', () => {
    const gate = createLatestGate()
    const reload = gate.next()
    const act = gate.next()
    expect(gate.isCurrent(reload)).toBe(false)
    expect(gate.isCurrent(act)).toBe(true)
  })
})
