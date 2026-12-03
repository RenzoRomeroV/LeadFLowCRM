import { describe, expect, it } from 'vitest'
import { PROSPECT_NO_PREFIX, PROSPECT_YES_PREFIX, isRejection, parseProspectPayload } from './replies'

describe('isRejection', () => {
  it('catches clear "no" replies, with or without accents and caps', () => {
    for (const text of ['No, gracias 🙏', 'NO ME INTERESA', 'no me escriban más', 'Stop', 'no molesten por favor', 'Dénme de baja']) {
      expect(isRejection(text)).toBe(true)
    }
  })

  it('does not treat interest as a rejection', () => {
    for (const text of ['Sí, me interesa', 'Hola, ¿cuánto cuesta?', 'Quiero ver modelos']) {
      expect(isRejection(text)).toBe(false)
    }
  })

  // Final review (critical): substring matching made "trabajan" (tra-BAJA-n)
  // an opt-out — an interested prospect asking how we work was excluded
  // forever. Only whole words / phrases count.
  it('never matches words that merely contain a rejection word', () => {
    for (const text of ['¿Cómo trabajan?', 'Trabajamos con reservas', 'Hay rebaja?', '¿baja el precio?', 'Nosotros no trabajamos domingos']) {
      expect(isRejection(text)).toBe(false)
    }
  })

  it('still catches a bare "no" or "baja" answer and "dar de baja"', () => {
    for (const text of ['No', 'no.', 'NO!', 'BAJA', 'Denme de baja por favor', 'quiero darme de baja']) {
      expect(isRejection(text)).toBe(true)
    }
  })
})

describe('parseProspectPayload', () => {
  it('reads the button payloads the sender puts on the template', () => {
    expect(PROSPECT_YES_PREFIX).toBe('PROSPECT_YES:')
    expect(PROSPECT_NO_PREFIX).toBe('PROSPECT_NO:')
    expect(parseProspectPayload('PROSPECT_YES:abc')).toEqual({ kind: 'yes', prospectId: 'abc' })
    expect(parseProspectPayload('PROSPECT_NO:abc')).toEqual({ kind: 'no', prospectId: 'abc' })
  })

  it('ignores everything else', () => {
    expect(parseProspectPayload('appointment_confirm:x')).toBeNull()
    expect(parseProspectPayload('PROSPECT_YES:')).toBeNull()
    expect(parseProspectPayload(null)).toBeNull()
  })
})
