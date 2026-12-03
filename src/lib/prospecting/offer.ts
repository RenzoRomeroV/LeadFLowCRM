/**
 * What to offer a business, from what Google knows about it (spec decision
 * 8.7): no website → a website; a website → automation. A mobile always goes
 * to WhatsApp (user decision 2026-12-02; before, a website with a low rating
 * went to calls). The template that congratulates the rating is never sent
 * below MIN_RATING (template-params), so a low-rated one needs a template
 * without the rating, or a call.
 */
export type ProspectOffer = 'web' | 'automation'
export type ProspectRoute = 'whatsapp' | 'calls'

export const MIN_RATING = 4.0

export function decideOffer(p: {
  website: string | null
  rating: number | null
  reviews: number | null
}): { offer: ProspectOffer; route: ProspectRoute } {
  if (!p.website?.trim()) return { offer: 'web', route: 'whatsapp' }
  return { offer: 'automation', route: 'whatsapp' }
}
