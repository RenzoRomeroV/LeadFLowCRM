import { describe, expect, it } from 'vitest'
import {
  buildWhatsappLink,
  buildWhatsappMessage,
  composePostCaption,
  extractRefCode,
  generateRefCode,
  normalizeWhatsappNumber,
} from './whatsapp-link'

describe('generateRefCode', () => {
  it('makes a "P" + 5-char code with at least one digit and no look-alike characters', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateRefCode()
      expect(code).toMatch(/^P[A-HJ-NP-Z2-9]{5}$/)
      expect(code).toMatch(/\d/)
    }
  })

  it('is what extractRefCode reads back', () => {
    const code = generateRefCode()
    expect(extractRefCode(buildWhatsappMessage('LeadFlow CRM', code))).toBe(code)
  })
})

describe('normalizeWhatsappNumber', () => {
  it('keeps only the digits of a plausible international number', () => {
    expect(normalizeWhatsappNumber('+51 980 740 893')).toBe('51980740893')
    expect(normalizeWhatsappNumber('51-980-740-893')).toBe('51980740893')
  })

  it('rejects empty or implausible numbers', () => {
    expect(normalizeWhatsappNumber('')).toBeNull()
    expect(normalizeWhatsappNumber('12345')).toBeNull()
    expect(normalizeWhatsappNumber('1'.repeat(16))).toBeNull()
    expect(normalizeWhatsappNumber(null)).toBeNull()
  })
})

describe('buildWhatsappMessage / buildWhatsappLink', () => {
  it('names the product and carries the reference code', () => {
    expect(buildWhatsappMessage('LeadFlow CRM', 'P7F3K2')).toBe(
      'Hola, vi su publicación de LeadFlow CRM y quiero más información (ref. P7F3K2)',
    )
    expect(buildWhatsappMessage(null, 'P7F3K2')).toBe(
      'Hola, vi su publicación y quiero más información (ref. P7F3K2)',
    )
  })

  it('opens WhatsApp on that number with the message pre-filled', () => {
    const link = buildWhatsappLink('51980740893', 'Hola, quiero info (ref. P7F3K2)')
    expect(link).toBe('https://wa.me/51980740893?text=Hola%2C%20quiero%20info%20(ref.%20P7F3K2)')
  })
})

describe('composePostCaption', () => {
  const wa = { whatsappNumber: '51980740893', refCode: 'P7F3K2', productName: 'LeadFlow CRM' }

  it('leaves the caption alone when the post has no WhatsApp contact', () => {
    expect(composePostCaption('Hola', 'facebook', null)).toBe('Hola')
    expect(composePostCaption('Hola', 'facebook', { ...wa, whatsappNumber: null })).toBe('Hola')
  })

  it('appends the clickable wa.me link on Facebook', () => {
    const caption = composePostCaption('Prueba LeadFlow', 'facebook', wa)
    expect(caption.startsWith('Prueba LeadFlow\n\n')).toBe(true)
    expect(caption).toContain('https://wa.me/51980740893?text=')
    expect(caption).toContain(encodeURIComponent('(ref. P7F3K2)').replace(/%28/g, '(').replace(/%29/g, ')'))
  })

  // Instagram captions don't make links clickable: show the number and
  // ask the lead to mention the code, which the webhook also recognizes.
  it('shows the number and the code on Instagram instead of a dead link', () => {
    const caption = composePostCaption('Prueba LeadFlow', 'instagram', wa)
    expect(caption).not.toContain('wa.me')
    expect(caption).toContain('+51980740893')
    expect(caption).toContain('P7F3K2')
  })
})

describe('extractRefCode', () => {
  it('finds the code in the pre-filled message, or typed on its own', () => {
    expect(extractRefCode('Hola, vi su publicación de X y quiero más información (ref. P7F3K2)')).toBe('P7F3K2')
    expect(extractRefCode('hola vengo de instagram, código p7f3k2')).toBe('P7F3K2')
  })

  it('ignores ordinary words and codes without a digit', () => {
    expect(extractRefCode('PLANES y PRESSA')).toBeNull()
    expect(extractRefCode('Hola, quiero información')).toBeNull()
    expect(extractRefCode('')).toBeNull()
  })
})
