import { describe, expect, it } from 'vitest'

import { createTtlCache } from './cache'

describe('createTtlCache', () => {
  it('returns a value until its TTL elapses', () => {
    let now = 0
    const cache = createTtlCache<string>({ ttlMs: 10 * 60_000, max: 10, now: () => now })
    cache.set('2026-11-01|2026-11-30', 'report')
    now += 9 * 60_000
    expect(cache.get('2026-11-01|2026-11-30')).toBe('report')
    now += 2 * 60_000
    expect(cache.get('2026-11-01|2026-11-30')).toBeUndefined()
  })

  it('evicts the oldest entry beyond max', () => {
    const cache = createTtlCache<number>({ ttlMs: 1000, max: 2, now: () => 0 })
    cache.set('a', 1)
    cache.set('b', 2)
    cache.set('c', 3)
    expect(cache.get('a')).toBeUndefined()
    expect(cache.get('b')).toBe(2)
    expect(cache.get('c')).toBe(3)
  })
})
