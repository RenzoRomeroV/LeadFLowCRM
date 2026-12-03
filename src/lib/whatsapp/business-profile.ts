/**
 * WhatsApp Business profile — pure validation + Meta payload building.
 * Limits per Meta's whatsapp_business_profile endpoint. No I/O.
 */

export const VERTICAL_OPTIONS = [
  'UNDEFINED',
  'OTHER',
  'AUTO',
  'BEAUTY',
  'APPAREL',
  'EDU',
  'ENTERTAIN',
  'EVENT_PLAN',
  'FINANCE',
  'GROCERY',
  'GOVT',
  'HOTEL',
  'HEALTH',
  'NONPROFIT',
  'PROF_SERVICES',
  'RETAIL',
  'TRAVEL',
  'RESTAURANT',
] as const

export type Vertical = (typeof VERTICAL_OPTIONS)[number]

export const PROFILE_LIMITS = {
  about: 139,
  description: 512,
  email: 128,
  address: 256,
  websites: 2,
  website: 256,
} as const

export interface ProfileFields {
  about?: string
  description?: string
  email?: string
  address?: string
  vertical?: string
  websites?: string[]
}

export type ValidateResult =
  | { ok: true; fields: ProfileFields }
  | { ok: false; error: string }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export function validateProfileUpdate(input: unknown): ValidateResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'invalid_body' }
  }
  const raw = input as Record<string, unknown>
  const fields: ProfileFields = {}

  for (const key of ['about', 'description', 'email', 'address', 'vertical'] as const) {
    const v = raw[key]
    if (v === undefined || v === null) continue
    if (typeof v !== 'string') return { ok: false, error: 'invalid_body' }
    fields[key] = v.trim()
  }
  if (raw.websites !== undefined && raw.websites !== null) {
    if (!Array.isArray(raw.websites) || raw.websites.some((w) => typeof w !== 'string')) {
      return { ok: false, error: 'invalid_body' }
    }
    fields.websites = (raw.websites as string[]).map((w) => w.trim()).filter(Boolean)
  }

  if ((fields.about?.length ?? 0) > PROFILE_LIMITS.about) {
    return { ok: false, error: 'about_too_long' }
  }
  if ((fields.description?.length ?? 0) > PROFILE_LIMITS.description) {
    return { ok: false, error: 'description_too_long' }
  }
  if (fields.email) {
    if (fields.email.length > PROFILE_LIMITS.email) return { ok: false, error: 'email_too_long' }
    if (!EMAIL_RE.test(fields.email)) return { ok: false, error: 'email_invalid' }
  }
  if ((fields.address?.length ?? 0) > PROFILE_LIMITS.address) {
    return { ok: false, error: 'address_too_long' }
  }
  if (fields.vertical && !(VERTICAL_OPTIONS as readonly string[]).includes(fields.vertical)) {
    return { ok: false, error: 'vertical_invalid' }
  }
  if (fields.websites) {
    if (fields.websites.length > PROFILE_LIMITS.websites) {
      return { ok: false, error: 'websites_too_many' }
    }
    for (const w of fields.websites) {
      if (w.length > PROFILE_LIMITS.website) return { ok: false, error: 'website_too_long' }
      if (!isHttpUrl(w)) return { ok: false, error: 'website_invalid' }
    }
  }
  return { ok: true, fields }
}

/**
 * Body for POST /{phone_number_id}/whatsapp_business_profile. Graph rejects
 * empty strings, so they are dropped; `websites: []` is valid (clears them).
 */
export function buildMetaProfilePayload(fields: ProfileFields): Record<string, unknown> {
  const out: Record<string, unknown> = { messaging_product: 'whatsapp' }
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'websites') {
      if (Array.isArray(v)) out.websites = v
    } else if (typeof v === 'string' && v !== '') {
      out[k] = v
    }
  }
  return out
}

export interface ProfileErrorInfo {
  code: 'meta_token' | 'meta_rate_limit' | 'meta_rejected' | 'meta_unreachable'
  status: number
  message?: string
}

const TOKEN_CODES = new Set([190, 102, 10, 200, 299])
const RATE_CODES = new Set([4, 17, 32, 613, 80007, 130429])

/** Meta failure -> stable code the UI translates. Never includes the token. */
export function mapMetaProfileError(err: unknown): ProfileErrorInfo {
  const e = err as { message?: unknown; code?: unknown; details?: unknown } | null
  const code = typeof e?.code === 'number' ? e.code : null
  if (code === null) return { code: 'meta_unreachable', status: 502 }
  if (TOKEN_CODES.has(code)) return { code: 'meta_token', status: 400 }
  if (RATE_CODES.has(code)) return { code: 'meta_rate_limit', status: 429 }
  const message =
    typeof e?.details === 'string' && e.details
      ? e.details
      : typeof e?.message === 'string'
        ? e.message
        : undefined
  return { code: 'meta_rejected', status: 502, message }
}
