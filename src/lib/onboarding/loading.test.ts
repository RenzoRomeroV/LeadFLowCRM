import { describe, expect, it } from 'vitest'
import { deriveLoading, loadingOnReload } from './loading'

describe('deriveLoading', () => {
  it('is never loading when disabled', () => {
    expect(deriveLoading({ enabled: false, loading: true, hasChecklist: false, error: false })).toBe(false)
  })
  it('is loading with no data and no error, even before the first fetch starts', () => {
    expect(deriveLoading({ enabled: true, loading: false, hasChecklist: false, error: false })).toBe(true)
  })
  it('is not loading after a failed first fetch', () => {
    expect(deriveLoading({ enabled: true, loading: false, hasChecklist: false, error: true })).toBe(false)
  })
  it('follows the flag once there is data', () => {
    expect(deriveLoading({ enabled: true, loading: false, hasChecklist: true, error: false })).toBe(false)
    expect(deriveLoading({ enabled: true, loading: true, hasChecklist: true, error: false })).toBe(true)
  })
})

describe('loadingOnReload', () => {
  it('shows loading only without a checklist (no flicker on refreshes)', () => {
    expect(loadingOnReload(false)).toBe(true)
    expect(loadingOnReload(true)).toBe(false)
  })
})
