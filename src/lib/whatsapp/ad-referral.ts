/** Extracts an ad attribution row from Meta's `referral` object — the
 *  one a "Click to WhatsApp" ad click attaches to the FIRST inbound
 *  message of the conversation it produced (RQ2026-1005 Fase 1). Pure,
 *  no Supabase — the webhook route owns deciding WHEN to call this
 *  (after its own idempotency check) and how to persist the result. */

export interface WhatsAppReferral {
  source_id?: string
  headline?: string
  body?: string
  source_url?: string
  media_type?: string
  ctwa_clid?: string
}

export interface AdAttributionInsert {
  account_id: string
  contact_id: string
  conversation_id: string
  ad_id: string
  headline: string | null
  body: string | null
  source_url: string | null
  media_type: string | null
  ctwa_clid: string | null
}

/** `null` when there's nothing to attribute — no referral at all, or a
 *  referral with no `source_id` (the ad's own id; without it there is
 *  no `ad_id` to group by, so the row would be useless noise). */
export function buildAdAttributionRow(
  referral: WhatsAppReferral | undefined,
  context: { accountId: string; contactId: string; conversationId: string },
): AdAttributionInsert | null {
  if (!referral?.source_id) return null
  return {
    account_id: context.accountId,
    contact_id: context.contactId,
    conversation_id: context.conversationId,
    ad_id: referral.source_id,
    headline: referral.headline ?? null,
    body: referral.body ?? null,
    source_url: referral.source_url ?? null,
    media_type: referral.media_type ?? null,
    ctwa_clid: referral.ctwa_clid ?? null,
  }
}
