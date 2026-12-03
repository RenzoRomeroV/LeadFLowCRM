import { describe, expect, it } from 'vitest'
import { computePublishStatus, type PlatformPublishResult } from './publish-status'

function result(overrides: Partial<PlatformPublishResult>): PlatformPublishResult {
  return { requested: false, postId: null, error: null, ...overrides }
}

describe('computePublishStatus', () => {
  it('is "published" when the only requested platform succeeds', () => {
    const facebook = result({ requested: true, postId: 'fb1' })
    const instagram = result({ requested: false })
    expect(computePublishStatus(facebook, instagram)).toBe('published')
  })

  it('is "published" when at least one of two requested platforms succeeds', () => {
    const facebook = result({ requested: true, postId: 'fb1' })
    const instagram = result({ requested: true, error: 'not connected' })
    expect(computePublishStatus(facebook, instagram)).toBe('published')
  })

  it('is "failed" when every requested platform fails', () => {
    const facebook = result({ requested: true, error: 'boom' })
    const instagram = result({ requested: true, error: 'boom too' })
    expect(computePublishStatus(facebook, instagram)).toBe('failed')
  })

  it('is "failed" when nothing was actually requested', () => {
    expect(computePublishStatus(result({}), result({}))).toBe('failed')
  })
})
