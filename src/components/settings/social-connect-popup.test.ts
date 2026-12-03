import { describe, expect, it } from 'vitest'
import {
  SOCIAL_POPUP_MESSAGE_TYPE,
  buildSocialPopupMessage,
  parseSocialPopupMessage,
} from './social-connect-popup'

const ORIGIN = 'https://crm.test'

describe('buildSocialPopupMessage', () => {
  it('carries the callback result back to the opener', () => {
    expect(buildSocialPopupMessage({ connected: '1', error: null })).toEqual({
      type: SOCIAL_POPUP_MESSAGE_TYPE,
      connected: '1',
      error: null,
    })
    expect(buildSocialPopupMessage({ connected: null, error: 'no_pages' })).toEqual({
      type: SOCIAL_POPUP_MESSAGE_TYPE,
      connected: null,
      error: 'no_pages',
    })
  })

  it('is null when the page was not opened by the callback (no result params)', () => {
    expect(buildSocialPopupMessage({ connected: null, error: null })).toBeNull()
  })
})

describe('parseSocialPopupMessage', () => {
  const msg = { type: SOCIAL_POPUP_MESSAGE_TYPE, connected: '1', error: null }

  it('accepts a result posted from the same origin', () => {
    expect(parseSocialPopupMessage(ORIGIN, ORIGIN, msg)).toEqual({ connected: '1', error: null })
  })

  it('ignores messages from another origin', () => {
    expect(parseSocialPopupMessage('https://evil.test', ORIGIN, msg)).toBeNull()
  })

  it('ignores unrelated messages and malformed payloads', () => {
    expect(parseSocialPopupMessage(ORIGIN, ORIGIN, { type: 'WA_EMBEDDED_SIGNUP' })).toBeNull()
    expect(parseSocialPopupMessage(ORIGIN, ORIGIN, 'hello')).toBeNull()
    expect(parseSocialPopupMessage(ORIGIN, ORIGIN, { type: SOCIAL_POPUP_MESSAGE_TYPE, connected: 5 })).toBeNull()
  })
})
