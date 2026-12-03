import { describe, expect, it } from 'vitest'
import { SIDEBAR_COLLAPSED_KEY, readSidebarCollapsed, writeSidebarCollapsed } from './sidebar-collapsed'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  }
}

describe('sidebar collapsed preference', () => {
  it('defaults to expanded when nothing is stored', () => {
    expect(readSidebarCollapsed(memoryStorage())).toBe(false)
  })

  it('reads a stored "1" as collapsed and anything else as expanded', () => {
    expect(readSidebarCollapsed(memoryStorage({ [SIDEBAR_COLLAPSED_KEY]: '1' }))).toBe(true)
    expect(readSidebarCollapsed(memoryStorage({ [SIDEBAR_COLLAPSED_KEY]: '0' }))).toBe(false)
    expect(readSidebarCollapsed(memoryStorage({ [SIDEBAR_COLLAPSED_KEY]: 'yes' }))).toBe(false)
  })

  it('round-trips through write/read', () => {
    const s = memoryStorage()
    writeSidebarCollapsed(s, true)
    expect(s.data.get(SIDEBAR_COLLAPSED_KEY)).toBe('1')
    expect(readSidebarCollapsed(s)).toBe(true)
    writeSidebarCollapsed(s, false)
    expect(readSidebarCollapsed(s)).toBe(false)
  })

  it('never throws when storage is unavailable or blocked', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readSidebarCollapsed(throwing)).toBe(false)
    expect(() => writeSidebarCollapsed(throwing, true)).not.toThrow()
    expect(readSidebarCollapsed(null)).toBe(false)
    expect(() => writeSidebarCollapsed(null, true)).not.toThrow()
  })
})
