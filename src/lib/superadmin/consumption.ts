/** Shared cost-bucketing logic for the Consumo module (RQ2026-1003 Fase
 *  C) — used by both the aggregate list endpoint and the per-account
 *  detail endpoint, so the two never disagree about what counts as
 *  "chat" vs "image" cost. */

export interface AiUsageLogRow {
  account_id: string
  mode: string
  cost_usd: number | null
  created_at: string
}

export interface AccountCostBreakdown {
  chatCostUsd: number
  captionCostUsd: number
  videoCostUsd: number
  imageCostUsd: number
  totalCostUsd: number
  /** True when at least one call in this account's window had no
   *  confirmed price (an unpriced BYO model) — the total above is a
   *  floor, not necessarily the full real spend. Never silently
   *  hidden from the SuperAdmin. */
  hasUnpricedCalls: boolean
}

function emptyBreakdown(): AccountCostBreakdown {
  return { chatCostUsd: 0, captionCostUsd: 0, videoCostUsd: 0, imageCostUsd: 0, totalCostUsd: 0, hasUnpricedCalls: false }
}

/** Bucket `ai_usage_log` rows by account, summing cost_usd into the
 *  Consumo module's 4 categories. Rows with a null cost_usd (unpriced)
 *  contribute 0 to the total but flip `hasUnpricedCalls`. */
export function breakdownByAccount(rows: AiUsageLogRow[]): Map<string, AccountCostBreakdown> {
  const result = new Map<string, AccountCostBreakdown>()
  for (const row of rows) {
    const entry = result.get(row.account_id) ?? emptyBreakdown()
    if (row.cost_usd == null) {
      entry.hasUnpricedCalls = true
    } else {
      const cost = row.cost_usd
      entry.totalCostUsd += cost
      if (row.mode === 'auto_reply' || row.mode === 'draft') entry.chatCostUsd += cost
      else if (row.mode === 'ad_caption') entry.captionCostUsd += cost
      else if (row.mode === 'ad_video_storyboard') entry.videoCostUsd += cost
      else if (row.mode === 'ad_image') entry.imageCostUsd += cost
    }
    result.set(row.account_id, entry)
  }
  return result
}
