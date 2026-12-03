import type { PriceConflict } from '@/types'

export type PriceSource = 'instructions' | 'knowledge' | 'products'

/** Display order: the products price always comes last. */
export const PRICE_SOURCES: PriceSource[] = ['instructions', 'knowledge', 'products']

export function priceSourceLabelKey(source: PriceSource): string {
  return `Agents.prices.sources.${source}`
}

export interface MentionGroup {
  source: PriceSource
  prices: number[]
}

/** Group a conflict's prices by source (distinct, ascending), products last. */
export function formatMentions(conflict: Pick<PriceConflict, 'mentions' | 'product_price'>): MentionGroup[] {
  const groups: MentionGroup[] = []
  for (const source of ['instructions', 'knowledge'] as const) {
    const prices = [
      ...new Set(conflict.mentions.filter((m) => m.source === source).map((m) => m.price)),
    ].sort((a, b) => a - b)
    if (prices.length) groups.push({ source, prices })
  }
  if (conflict.product_price != null) {
    groups.push({ source: 'products', prices: [conflict.product_price] })
  }
  return groups
}

/** "S/ 12" / "S/ 12.50" — same style the server uses in its own messages. */
export function formatPrice(n: number): string {
  return `S/ ${Number.isInteger(n) ? n : n.toFixed(2)}`
}

/** Accepts "12", "12.5", "12,50" (max 2 decimals); null for anything else (hex, exponent, <= 0). */
export function parsePriceInput(raw: string): number | null {
  const v = raw.trim()
  if (!/^\d+([.,]\d{1,2})?$/.test(v)) return null
  const n = Number(v.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

export const SKIP_REASONS = [
  'excerpt_not_found',
  'excerpt_ambiguous',
  'price_not_in_excerpt',
  'source_not_found',
  'save_failed',
  'reindex_failed',
] as const

/** Unknown reasons fall back to 'generic' so the UI never shows a raw code. */
export function skipReasonKey(reason: string): string {
  return (SKIP_REASONS as readonly string[]).includes(reason) ? reason : 'generic'
}

export interface SkippedFragment {
  source: PriceSource
  documentId?: string | null
  reason: string
}

/** "Pollo - Instrucciones (el texto cambió), Pollo - Productos (...)" for the "check by hand" note. */
export function formatSkipped(
  items: SkippedFragment[],
  product: string,
  labels: { source: (s: PriceSource) => string; reason: (key: string) => string },
): string[] {
  return items.map(
    (i) => `${product} - ${labels.source(i.source)} (${labels.reason(skipReasonKey(i.reason))})`,
  )
}

/** Which panel message a scan response maps to; null when the scan ran normally. */
export function scanOutcomeKey(ok: boolean, data: unknown): 'scanSkipped' | 'scanNotEnabled' | 'scanCooldown' | 'scanError' | 'scanFailed' | null {
  const d = (data ?? {}) as { skipped?: unknown; error?: unknown }
  if (!ok) return d.error === 'scan_failed' ? 'scanError' : 'scanFailed'
  if (d.skipped === 'ai_inactive') return 'scanSkipped'
  if (d.skipped === 'not_enabled') return 'scanNotEnabled'
  if (d.skipped === 'cooldown') return 'scanCooldown'
  return null
}

/** "¿Actualizar en todas partes?" only for admins (the route requires admin) and when a conflict exists. */
export function shouldOfferUpdateEverywhere(canManage: boolean, conflictId: string | null | undefined): boolean {
  return canManage && !!conflictId
}

/** Fire-and-forget re-scan after a save; panels listen for the event to refresh. */
export const PRICE_SCAN_EVENT = 'price-conflicts-changed'

export function triggerPriceScan(): void {
  if (typeof window === 'undefined') return
  void fetch('/api/ai/price-conflicts/scan', { method: 'POST' })
    .catch(() => {})
    .finally(() => window.dispatchEvent(new Event(PRICE_SCAN_EVENT)))
}
