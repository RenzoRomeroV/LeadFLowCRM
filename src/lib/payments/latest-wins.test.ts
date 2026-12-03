import { describe, it, expect } from 'vitest'
import { createLatestGuard } from './latest-wins'

describe('createLatestGuard', () => {
  it('only the latest token is current', () => {
    const g = createLatestGuard()
    const a = g.next()
    const b = g.next()
    expect(g.isCurrent(a)).toBe(false)
    expect(g.isCurrent(b)).toBe(true)
  })

  it('invalidate makes in-flight tokens stale', () => {
    const g = createLatestGuard()
    const a = g.next()
    g.invalidate()
    expect(g.isCurrent(a)).toBe(false)
  })
})
