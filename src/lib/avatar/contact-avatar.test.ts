import { describe, expect, it } from 'vitest'
import { contactAvatarSeed, contactAvatarUri } from './contact-avatar'

// WhatsApp/Meta never give us the customer's photo, so every contact gets an
// illustrated "Notionists" avatar, generated locally (no contact data leaves
// the browser) and always the same for the same contact.
describe('contactAvatarSeed', () => {
  it('prefers the phone (digits only), the one key every screen has', () => {
    expect(contactAvatarSeed({ phone: '+51 980 740 893', id: 'abc', name: 'Ana' })).toBe('51980740893')
  })

  it('falls back to the id, then the name, then a fixed value', () => {
    expect(contactAvatarSeed({ phone: null, id: 'abc', name: 'Ana' })).toBe('abc')
    expect(contactAvatarSeed({ phone: '', name: 'Ana' })).toBe('Ana')
    expect(contactAvatarSeed({})).toBe('contact')
  })
})

describe('contactAvatarUri', () => {
  it('is an inline SVG data URI', () => {
    expect(contactAvatarUri('51980740893')).toMatch(/^data:image\/svg\+xml/)
  })

  it('is the same drawing every time for the same contact', () => {
    expect(contactAvatarUri('51980740893')).toBe(contactAvatarUri('51980740893'))
  })

  it('differs between contacts', () => {
    expect(contactAvatarUri('51980740893')).not.toBe(contactAvatarUri('447974905044'))
  })
})
