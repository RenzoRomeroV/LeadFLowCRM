/**
 * "Promocionar" for published posts. Until the app has Meta's ads
 * permissions, the boost itself happens on Facebook; LeadFlow keeps the
 * results: a boosted post's "Click to WhatsApp" ad arrives with Meta's
 * referral (the ad's own id and text), and this matches that text back to
 * the post so the post's spend, leads and sales live under one key.
 * Pure: safe from client and server.
 */
import { extractRefCode } from './whatsapp-link'

/** Meta's ad center (boosting from Business Suite, also for Instagram). */
export const AD_CENTER_URL = 'https://business.facebook.com/latest/ad_center'

/** Shortest caption start that may identify a post on its own. */
const MIN_MATCH_CHARS = 30
const MATCH_CHARS = 60

/** The Rendimiento key of a post: its ad_attributions.ad_id and ad_spend.ad_id. */
export function postAdKey(post: { id: string; ref_code: string | null }): string {
  return post.ref_code ? `post:${post.ref_code}` : `post-id:${post.id}`
}

export function facebookPostUrl(facebookPostId: string | null | undefined): string | null {
  return facebookPostId ? `https://www.facebook.com/${facebookPostId}` : null
}

/** The post code in an ad's text: the Facebook caption carries it inside the
 *  URL-encoded wa.me link, the Instagram caption as plain text. */
export function refCodeInAdText(text: string | null | undefined): string | null {
  if (!text) return null
  let decoded = text
  try {
    decoded = decodeURIComponent(text)
  } catch {
    decoded = text.replace(/%20/g, ' ').replace(/%28/gi, '(').replace(/%29/gi, ')')
  }
  return extractRefCode(decoded)
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/(…|\.\.\.)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface BoostablePost {
  id: string
  ref_code: string | null
  body: string | null
}

/**
 * The post an ad promotes: first by the post code in the ad text, else by
 * the start of the caption (Meta may cut the text before the code). Null
 * when nothing matches or two posts start the same way — never a guess.
 */
export function matchBoostedPost<T extends BoostablePost>(
  ad: { body: string | null | undefined; headline: string | null | undefined },
  posts: T[],
): T | null {
  const code = refCodeInAdText(ad.body) ?? refCodeInAdText(ad.headline)
  if (code) {
    const byCode = posts.find((p) => p.ref_code === code)
    if (byCode) return byCode
  }

  const adText = normalize(ad.body ?? '')
  if (adText.length < MIN_MATCH_CHARS) return null
  const matches = posts.filter((p) => {
    const postText = normalize(p.body ?? '')
    const n = Math.min(adText.length, postText.length, MATCH_CHARS)
    return n >= MIN_MATCH_CHARS && adText.slice(0, n) === postText.slice(0, n)
  })
  return matches.length === 1 ? matches[0]! : null
}
