/** Pure aggregation for the Publicidad "Rendimiento" tab (RQ2026-1005
 *  Fase 1) — same bucket-in-JS-over-account-filtered-rows shape as
 *  SuperAdmin's consumption.ts/statistics route this session, not raw
 *  SQL. See the design doc's "Decisiones de diseño" for why leads and
 *  deal-outcomes use two different attribution rules. */

export const INTERESTED_WINDOW_DAYS = 14

export interface AttributionRow {
  contact_id: string
  ad_id: string
  headline: string | null
  captured_at: string
}

export interface DealRow {
  contact_id: string
  status: 'open' | 'won' | 'lost'
  updated_at: string
}

export interface AdSpendRow {
  ad_id: string
  label: string | null
  amount: number
}

export interface AdPerformance {
  adId: string
  headline: string | null
  label: string | null
  leadsCount: number
  interestedCount: number
  staleCount: number
  wonCount: number
  lostCount: number
  spend: number
  /** `null` when leadsCount is 0 — never a fabricated number. */
  cpaPerLead: number | null
  /** `null` when wonCount is 0 — never a fabricated number. */
  cpaPerSale: number | null
}

export function buildAdPerformance(
  attributions: AttributionRow[],
  deals: DealRow[],
  spend: AdSpendRow[],
  now: Date,
): AdPerformance[] {
  // "Leads for this ad" = any contact who ever clicked it — every click
  // is its own lead-generation event, even if the same contact later
  // clicked a different ad too.
  const leadsByAd = new Map<string, Set<string>>()
  // "Which ad gets credit for this contact's deals" = their MOST
  // RECENT click (last-touch) — a sale is one indivisible event, so it
  // can't be split across several ads the way lead counts can.
  const lastTouchByContact = new Map<string, { adId: string; capturedAt: string }>()
  const headlineByAd = new Map<string, string | null>()

  for (const row of attributions) {
    if (!leadsByAd.has(row.ad_id)) leadsByAd.set(row.ad_id, new Set())
    leadsByAd.get(row.ad_id)!.add(row.contact_id)

    const existingHeadline = headlineByAd.get(row.ad_id)
    if (existingHeadline === undefined || row.headline) {
      headlineByAd.set(row.ad_id, row.headline)
    }

    const current = lastTouchByContact.get(row.contact_id)
    if (!current || row.captured_at > current.capturedAt) {
      lastTouchByContact.set(row.contact_id, { adId: row.ad_id, capturedAt: row.captured_at })
    }
  }

  const spendByAd = new Map<string, AdSpendRow>()
  for (const row of spend) spendByAd.set(row.ad_id, row)

  const adIds = new Set<string>([...leadsByAd.keys(), ...spendByAd.keys()])

  const staleBefore = new Date(now.getTime() - INTERESTED_WINDOW_DAYS * 24 * 60 * 60 * 1000)

  return Array.from(adIds).map((adId) => {
    const leadsCount = leadsByAd.get(adId)?.size ?? 0

    let interestedCount = 0
    let staleCount = 0
    let wonCount = 0
    let lostCount = 0
    for (const deal of deals) {
      const touch = lastTouchByContact.get(deal.contact_id)
      if (!touch || touch.adId !== adId) continue
      if (deal.status === 'won') wonCount++
      else if (deal.status === 'lost') lostCount++
      else if (new Date(deal.updated_at) >= staleBefore) interestedCount++
      else staleCount++
    }

    const spendRow = spendByAd.get(adId)
    const spendAmount = spendRow?.amount ?? 0

    return {
      adId,
      headline: headlineByAd.get(adId) ?? null,
      label: spendRow?.label ?? null,
      leadsCount,
      interestedCount,
      staleCount,
      wonCount,
      lostCount,
      spend: spendAmount,
      cpaPerLead: leadsCount > 0 ? spendAmount / leadsCount : null,
      cpaPerSale: wonCount > 0 ? spendAmount / wonCount : null,
    }
  })
}
