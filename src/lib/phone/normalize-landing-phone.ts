import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils'

/**
 * Normalize a phone number typed by a landing-page visitor into the
 * project's digits-only convention (matches `contacts.phone`), so the
 * contact dedups cleanly against the same number WhatsApp later
 * delivers for an inbound message.
 *
 * Visitors almost never type a country code — the Peru bare-mobile
 * case (9 digits, leading 9) is handled explicitly, ported from the
 * old LeadFlow backend's `phone_normalizer.py`. Scoped to this one
 * capture path; `parseInternationalPhone` (used by CSV import, the
 * manual contact form, and the v1 API) is never modified.
 */
export function normalizeLandingPhone(raw: string | null | undefined): string | null {
  if (!raw) return null
  const compact = raw.trim().replace(/[\s().-]/g, '')
  if (compact.startsWith('+')) return parseInternationalPhone(compact)
  const digits = compact.replace(/\D/g, '')
  if (!digits) return null
  if (/^9\d{8}$/.test(digits)) return parseInternationalPhone(`+51${digits}`)
  return parseInternationalPhone(`+${digits}`)
}
