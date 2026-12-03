import { describe, it, expect } from 'vitest'
import { canBeApprover, isSimpleResultTemplate } from './settings-eligibility'

describe('canBeApprover', () => {
  it('accepts agent, admin and owner only', () => {
    expect(['agent', 'admin', 'owner'].map(canBeApprover)).toEqual([true, true, true])
    expect(canBeApprover('viewer')).toBe(false)
    expect(canBeApprover(undefined)).toBe(false)
  })
})

describe('isSimpleResultTemplate', () => {
  it('accepts a plain text template with no variables', () => {
    expect(isSimpleResultTemplate({ body_text: 'Tu pago fue confirmado. ¡Gracias!' })).toBe(true)
    expect(isSimpleResultTemplate({ body_text: 'Hola', header_type: 'text', header_content: 'Pago' })).toBe(true)
  })

  it('rejects templates with body or header variables', () => {
    expect(isSimpleResultTemplate({ body_text: 'Hola {{1}}, tu pago fue confirmado' })).toBe(false)
    expect(
      isSimpleResultTemplate({ body_text: 'Hola', header_type: 'text', header_content: 'Pago de {{1}}' }),
    ).toBe(false)
  })

  it('rejects templates with a media header, which cannot be sent with only a name', () => {
    for (const header_type of ['image', 'video', 'document'] as const) {
      expect(isSimpleResultTemplate({ body_text: 'Hola', header_type })).toBe(false)
    }
  })
})
