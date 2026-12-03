import { describe, expect, it } from 'vitest'
import { parseEmbeddedSignupMessage } from './embedded-signup-message'

const FB = 'https://www.facebook.com'

function msg(event: string, data: Record<string, unknown> | null = {}) {
  return JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event, data })
}

describe('parseEmbeddedSignupMessage', () => {
  it('parses FINISH sent as a JSON string from www.facebook.com', () => {
    expect(
      parseEmbeddedSignupMessage(FB, msg('FINISH', { waba_id: 'W', phone_number_id: 'P' })),
    ).toEqual({ kind: 'finish', wabaId: 'W', phoneNumberId: 'P' })
  })

  it('accepts the payload as an already-parsed object', () => {
    expect(
      parseEmbeddedSignupMessage(FB, {
        type: 'WA_EMBEDDED_SIGNUP',
        event: 'FINISH',
        data: { waba_id: 'W', phone_number_id: 'P' },
      }),
    ).toEqual({ kind: 'finish', wabaId: 'W', phoneNumberId: 'P' })
  })

  it('accepts the bare facebook.com host and other *.facebook.com subdomains', () => {
    const data = msg('FINISH', { waba_id: 'W', phone_number_id: 'P' })
    expect(parseEmbeddedSignupMessage('https://facebook.com', data)?.kind).toBe('finish')
    expect(parseEmbeddedSignupMessage('https://web.facebook.com', data)?.kind).toBe('finish')
  })

  it('treats FINISH_ONLY_WABA without phone_number_id as finish with a null phone', () => {
    expect(parseEmbeddedSignupMessage(FB, msg('FINISH_ONLY_WABA', { waba_id: 'W' }))).toEqual({
      kind: 'finish',
      wabaId: 'W',
      phoneNumberId: null,
    })
  })

  it('rejects the same message from a non-Facebook origin', () => {
    const data = msg('FINISH', { waba_id: 'W', phone_number_id: 'P' })
    expect(parseEmbeddedSignupMessage('https://evil.com', data)).toBeNull()
    expect(parseEmbeddedSignupMessage('https://facebook.com.evil.com', data)).toBeNull()
    expect(parseEmbeddedSignupMessage('https://evilfacebook.com', data)).toBeNull()
  })

  it('rejects a Facebook origin over plain http', () => {
    const data = msg('FINISH', { waba_id: 'W', phone_number_id: 'P' })
    expect(parseEmbeddedSignupMessage('http://www.facebook.com', data)).toBeNull()
  })

  it('rejects an origin that is not a URL', () => {
    const data = msg('FINISH', { waba_id: 'W', phone_number_id: 'P' })
    expect(parseEmbeddedSignupMessage('null', data)).toBeNull()
    expect(parseEmbeddedSignupMessage('', data)).toBeNull()
  })

  it('parses CANCEL with its current_step', () => {
    expect(
      parseEmbeddedSignupMessage(FB, msg('CANCEL', { current_step: 'PHONE_NUMBER_SETUP' })),
    ).toEqual({ kind: 'cancel', step: 'PHONE_NUMBER_SETUP' })
  })

  it('parses ERROR with its error_message', () => {
    expect(parseEmbeddedSignupMessage(FB, msg('ERROR', { error_message: 'boom' }))).toEqual({
      kind: 'error',
      message: 'boom',
    })
  })

  it('returns null fields when CANCEL / ERROR carry no details', () => {
    expect(parseEmbeddedSignupMessage(FB, msg('CANCEL', null))).toEqual({
      kind: 'cancel',
      step: null,
    })
    expect(parseEmbeddedSignupMessage(FB, msg('ERROR'))).toEqual({
      kind: 'error',
      message: null,
    })
  })

  it('returns null for invalid JSON', () => {
    expect(parseEmbeddedSignupMessage(FB, '{not json')).toBeNull()
  })

  it('returns null for a different type', () => {
    expect(
      parseEmbeddedSignupMessage(
        FB,
        JSON.stringify({ type: 'SOMETHING_ELSE', event: 'FINISH', data: { waba_id: 'W' } }),
      ),
    ).toBeNull()
  })

  it('returns null for an unknown event', () => {
    expect(parseEmbeddedSignupMessage(FB, msg('WHATEVER'))).toBeNull()
  })

  it('returns null when data is null or not an object', () => {
    expect(parseEmbeddedSignupMessage(FB, null)).toBeNull()
    expect(parseEmbeddedSignupMessage(FB, 'null')).toBeNull()
    expect(parseEmbeddedSignupMessage(FB, 42)).toBeNull()
  })
})
