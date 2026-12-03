import { describe, expect, it } from 'vitest'
import {
  VERTICAL_OPTIONS,
  buildMetaProfilePayload,
  mapMetaProfileError,
  validateProfileUpdate,
} from './business-profile'

describe('validateProfileUpdate', () => {
  it('accepts a full valid profile and trims values', () => {
    const r = validateProfileUpdate({
      about: '  Hola  ',
      description: 'Desc',
      email: 'a@b.co',
      address: 'Calle 1',
      vertical: 'RETAIL',
      websites: [' https://a.com ', 'http://b.com'],
    })
    expect(r).toEqual({
      ok: true,
      fields: {
        about: 'Hola',
        description: 'Desc',
        email: 'a@b.co',
        address: 'Calle 1',
        vertical: 'RETAIL',
        websites: ['https://a.com', 'http://b.com'],
      },
    })
  })

  it.each([
    [{ about: 'x'.repeat(140) }, 'about_too_long'],
    [{ description: 'x'.repeat(513) }, 'description_too_long'],
    [{ email: 'x'.repeat(125) + '@b.co' }, 'email_too_long'],
    [{ email: 'not-an-email' }, 'email_invalid'],
    [{ address: 'x'.repeat(257) }, 'address_too_long'],
    [{ websites: ['https://a.com', 'https://b.com', 'https://c.com'] }, 'websites_too_many'],
    [{ websites: ['ftp://a.com'] }, 'website_invalid'],
    [{ websites: ['nope'] }, 'website_invalid'],
    [{ websites: ['https://a.com/' + 'x'.repeat(260)] }, 'website_too_long'],
    [{ vertical: 'BOGUS' }, 'vertical_invalid'],
  ])('rejects %j with %s', (input, error) => {
    expect(validateProfileUpdate(input)).toEqual({ ok: false, error })
  })

  it('accepts boundary lengths', () => {
    const r = validateProfileUpdate({
      about: 'x'.repeat(139),
      description: 'x'.repeat(512),
      address: 'x'.repeat(256),
    })
    expect(r.ok).toBe(true)
  })

  it('rejects non-object input and non-string fields', () => {
    expect(validateProfileUpdate(null)).toEqual({ ok: false, error: 'invalid_body' })
    expect(validateProfileUpdate({ about: 5 })).toEqual({ ok: false, error: 'invalid_body' })
    expect(validateProfileUpdate({ websites: 'x' })).toEqual({ ok: false, error: 'invalid_body' })
  })

  it('exposes the fixed vertical list', () => {
    expect(VERTICAL_OPTIONS).toContain('RESTAURANT')
    expect(VERTICAL_OPTIONS).toHaveLength(18)
  })
})

describe('buildMetaProfilePayload', () => {
  it('drops empty strings but keeps websites: []', () => {
    expect(
      buildMetaProfilePayload({ about: 'Hi', description: '', email: '', websites: [] }),
    ).toEqual({ messaging_product: 'whatsapp', about: 'Hi', websites: [] })
  })

  it('omits websites when not provided', () => {
    expect(buildMetaProfilePayload({ about: 'Hi' })).toEqual({
      messaging_product: 'whatsapp',
      about: 'Hi',
    })
  })
})

describe('mapMetaProfileError', () => {
  it('maps auth, rate limit and generic errors', () => {
    expect(mapMetaProfileError({ message: 'x', code: 190 }).code).toBe('meta_token')
    expect(mapMetaProfileError({ message: 'x', code: 4 }).code).toBe('meta_rate_limit')
    const g = mapMetaProfileError({ message: 'bad about', code: 100 })
    expect(g).toMatchObject({ code: 'meta_rejected', status: 502, message: 'bad about' })
    expect(mapMetaProfileError(new Error('boom')).code).toBe('meta_unreachable')
  })

  it('prefers Meta details over the terse message', () => {
    const g = mapMetaProfileError({ message: 'Invalid parameter', code: 100, details: 'About too long' })
    expect(g.message).toBe('About too long')
  })
})
