/**
 * "Escríbenos por WhatsApp" for organic posts: a wa.me link whose
 * pre-filled message names the product and carries the post's reference
 * code ("ref. P7F3K2"). The webhook reads the code back
 * (post-referral.ts) to know which post and product the lead came from.
 * Pure: safe from client and server.
 */

// No I, O, 0, 1: easy to read back and to type from an Instagram caption.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const ALPHABET = LETTERS + DIGITS

export type PostPlatform = 'facebook' | 'instagram'

export interface PostWhatsappContact {
  whatsappNumber: string | null
  refCode: string | null
  productName: string | null
}

/** "P" + 5 characters, at least one a digit (so ordinary words never match). */
export function generateRefCode(rand: () => number = Math.random): string {
  const pick = (chars: string) => chars[Math.floor(rand() * chars.length)]!
  const chars = Array.from({ length: 5 }, () => pick(ALPHABET))
  if (!chars.some((c) => DIGITS.includes(c))) chars[Math.floor(rand() * 5)] = pick(DIGITS)
  return `P${chars.join('')}`
}

/** Digits only ("+51 980 740 893" → "51980740893"); null unless 8–15 digits. */
export function normalizeWhatsappNumber(raw: string | null | undefined): string | null {
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  return digits.length >= 8 && digits.length <= 15 ? digits : null
}

export function buildWhatsappMessage(productName: string | null, refCode: string): string {
  const of = productName?.trim() ? ` de ${productName.trim()}` : ''
  return `Hola, vi su publicación${of} y quiero más información (ref. ${refCode})`
}

export function buildWhatsappLink(number: string, message: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`
}

/** The text actually published: the caption plus the WhatsApp contact.
 *  Facebook gets the clickable link; Instagram (links in captions are not
 *  clickable) gets the number and the code to mention. */
export function composePostCaption(
  body: string,
  platform: PostPlatform,
  contact: PostWhatsappContact | null,
): string {
  const number = normalizeWhatsappNumber(contact?.whatsappNumber)
  const code = contact?.refCode
  if (!number || !code) return body
  const footer =
    platform === 'facebook'
      ? `💬 Escríbenos por WhatsApp: ${buildWhatsappLink(number, buildWhatsappMessage(contact.productName, code))}`
      : `💬 Escríbenos por WhatsApp al +${number} y menciona el código ${code}`
  return body.trim() ? `${body.trimEnd()}\n\n${footer}` : footer
}

const CODE_RE = /\bP[A-HJ-NP-Z2-9]{5}\b/gi

/** The post reference code in an inbound message, if any (upper-cased). */
export function extractRefCode(text: string | null | undefined): string | null {
  if (!text) return null
  for (const match of text.matchAll(CODE_RE)) {
    const code = match[0].toUpperCase()
    if (/\d/.test(code)) return code
  }
  return null
}
