import { describe, expect, it } from 'vitest'
import { resolveSocialBanner } from './social-accounts-banner'

describe('resolveSocialBanner', () => {
  it('returns a success banner for ?connected=1', () => {
    expect(resolveSocialBanner({ connected: '1', error: null })).toEqual({
      kind: 'success',
      messageKey: 'connected',
    })
  })

  it('returns an error banner for ?error=no_pages', () => {
    expect(resolveSocialBanner({ connected: null, error: 'no_pages' })).toEqual({
      kind: 'error',
      messageKey: 'errorNoPages',
    })
  })

  it('returns a "page permission not given" banner for ?error=pages_declined', () => {
    expect(resolveSocialBanner({ connected: null, error: 'pages_declined' })).toEqual({
      kind: 'error',
      messageKey: 'errorPagesDeclined',
    })
  })

  it('returns a generic error banner for any other error code', () => {
    expect(resolveSocialBanner({ connected: null, error: 'connect_failed' })).toEqual({
      kind: 'error',
      messageKey: 'errorGeneric',
    })
    expect(resolveSocialBanner({ connected: null, error: 'state_mismatch' })).toEqual({
      kind: 'error',
      messageKey: 'errorGeneric',
    })
  })

  it('returns null when neither param is present', () => {
    expect(resolveSocialBanner({ connected: null, error: null })).toBeNull()
  })
})
