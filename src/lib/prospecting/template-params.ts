/**
 * Which templates a prospecting campaign can use and how a prospect fills
 * them: {{1}} = business name, {{2}} = Google rating ("4.9"). The first
 * quick-reply button answers "yes", the second "no"; the sender puts
 * PROSPECT_YES/NO:<id> payloads on them so the webhook knows who answered.
 */
import { MIN_RATING } from './offer'
import { PROSPECT_NO_PREFIX, PROSPECT_YES_PREFIX } from './replies'

export interface CampaignTemplate {
  status: string
  category: string
  body_text: string
  buttons: { type: string; text?: string }[] | null
}

export type TemplateCheck =
  | { ok: true; usesRating: boolean }
  | { ok: false; reason: 'not_approved' | 'not_marketing' | 'needs_two_quick_replies' | 'too_many_variables' }

function variableIndices(body: string): number[] {
  return [...new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b)
}

function quickReplyIndices(buttons: CampaignTemplate['buttons']): number[] {
  return (buttons ?? []).flatMap((b, i) => (b.type?.toUpperCase() === 'QUICK_REPLY' ? [i] : []))
}

export function validateCampaignTemplate(t: CampaignTemplate): TemplateCheck {
  if (t.status?.toUpperCase() !== 'APPROVED') return { ok: false, reason: 'not_approved' }
  if (t.category?.toUpperCase() !== 'MARKETING') return { ok: false, reason: 'not_marketing' }
  if (quickReplyIndices(t.buttons).length < 2) return { ok: false, reason: 'needs_two_quick_replies' }
  const vars = variableIndices(t.body_text ?? '')
  if (vars.some((v) => v > 2)) return { ok: false, reason: 'too_many_variables' }
  return { ok: true, usesRating: vars.includes(2) }
}

/**
 * null when the template mentions the rating and the prospect has none or one
 * below MIN_RATING (the template congratulates it: never for 3.5 ⭐).
 */
export function buildProspectSendParams(
  t: CampaignTemplate,
  p: { id: string; name: string; rating: number | null },
): { body: string[]; buttonParams: Record<number, string> } | null {
  const vars = variableIndices(t.body_text ?? '')
  const usesRating = vars.includes(2)
  if (usesRating && (p.rating == null || p.rating < MIN_RATING)) return null
  const body = vars.length === 0 ? [] : usesRating ? [p.name, p.rating!.toFixed(1)] : [p.name]
  const [yes, no] = quickReplyIndices(t.buttons)
  const buttonParams: Record<number, string> = {}
  if (yes !== undefined) buttonParams[yes] = `${PROSPECT_YES_PREFIX}${p.id}`
  if (no !== undefined) buttonParams[no] = `${PROSPECT_NO_PREFIX}${p.id}`
  return { body, buttonParams }
}

/**
 * The template a business of this offer will most likely get, for the
 * preview: the one named after the offer, else by whether it uses the rating.
 */
export function templateForOffer<T extends { name: string; body_text: string }>(
  templates: T[],
  offer: 'web' | 'automation',
): T | null {
  const named = templates.find((t) => (offer === 'web' ? /web/i : /automat/i).test(t.name))
  if (named) return named
  const wantsRating = offer === 'automation'
  return templates.find((t) => variableIndices(t.body_text ?? '').includes(2) === wantsRating) ?? templates[0] ?? null
}

export function renderTemplateBody(bodyText: string, values: string[]): string {
  return bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (match, n: string) => values[Number(n) - 1] ?? match)
}
