/**
 * Peruvian phone classification for prospects: a mobile (9 digits starting
 * with 9) can get WhatsApp; anything else with digits is a landline for the
 * call list. `normalized` is digits only with the 51 country code — the same
 * shape as contacts.phone_normalized, so dedupe is a plain equality.
 */
export type PhoneKind = 'mobile' | 'landline' | 'none'

export interface ClassifiedPhone {
  kind: PhoneKind
  e164: string | null
  normalized: string | null
}

const NONE: ClassifiedPhone = { kind: 'none', e164: null, normalized: null }

/** National significant number (no country code, no trunk 0), or null. */
function nationalDigits(international: string | null, national: string | null): string | null {
  const intl = (international ?? '').replace(/\D/g, '')
  if (intl.startsWith('51') && intl.length > 2) return intl.slice(2)
  const nat = (national ?? '').replace(/\D/g, '').replace(/^0+/, '')
  return nat || null
}

export function classifyPeruPhone(international: string | null, national: string | null): ClassifiedPhone {
  const n = nationalDigits(international, national)
  if (!n) return NONE
  const normalized = `51${n}`
  return {
    kind: /^9\d{8}$/.test(n) ? 'mobile' : 'landline',
    e164: `+${normalized}`,
    normalized,
  }
}
