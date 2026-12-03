import { describe, expect, it } from 'vitest'
import { classifyPeruPhone } from './phone'

describe('classifyPeruPhone', () => {
  it('recognizes a Peruvian mobile (9 digits starting with 9)', () => {
    expect(classifyPeruPhone('+51 986 893 726', '986 893 726')).toEqual({
      kind: 'mobile',
      e164: '+51986893726',
      normalized: '51986893726',
    })
    // Only the national format available.
    expect(classifyPeruPhone(null, '906 804 005')).toEqual({
      kind: 'mobile',
      e164: '+51906804005',
      normalized: '51906804005',
    })
  })

  it('sends everything else with digits to calls (landline)', () => {
    expect(classifyPeruPhone('+51 1 4455667', '(01) 4455667')).toMatchObject({
      kind: 'landline',
      e164: '+514455667'.replace('+514', '+5114'),
      normalized: '5114455667',
    })
  })

  it('has nothing to call without digits', () => {
    expect(classifyPeruPhone(null, null)).toEqual({ kind: 'none', e164: null, normalized: null })
    expect(classifyPeruPhone('', '  ')).toEqual({ kind: 'none', e164: null, normalized: null })
  })
})
