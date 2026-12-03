/**
 * Reading a prospect's answer: the template's quick-reply payloads
 * (PROSPECT_YES:<id> / PROSPECT_NO:<id>, set by the sender) and clear
 * "no" phrases typed as text. A "no" is final: never written to again.
 */
export const PROSPECT_YES_PREFIX = 'PROSPECT_YES:'
export const PROSPECT_NO_PREFIX = 'PROSPECT_NO:'

// Whole words / phrases on lowercased, accent-free text — never substrings:
// "tra-baja-n" once opted out a prospect asking how we work.
const REJECTION_PATTERNS = [
  /\bno me interesa\b/,
  /\bno,? gracias\b/,
  /\bstop\b/,
  /\bno (me )?escriban\b/,
  /\bno (me )?molesten\b/,
  /\bde baja\b/, // "dar de baja", "denme de baja", "darme de baja"
  /^\W*(no|baja)\W*$/, // the whole answer is just "No" / "BAJA"
]

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function isRejection(text: string): boolean {
  const t = normalize(text)
  return REJECTION_PATTERNS.some((re) => re.test(t))
}

export function parseProspectPayload(id: string | null | undefined): { kind: 'yes' | 'no'; prospectId: string } | null {
  if (!id) return null
  for (const [prefix, kind] of [
    [PROSPECT_YES_PREFIX, 'yes'],
    [PROSPECT_NO_PREFIX, 'no'],
  ] as const) {
    if (id.startsWith(prefix)) {
      const prospectId = id.slice(prefix.length).trim()
      return prospectId ? { kind, prospectId } : null
    }
  }
  return null
}
