/** Buckets one account's itemized ai_usage_log calls into a per-day,
 *  per-category PEN series for the Consumo detail chart. Pure — the
 *  page converts the category keys to translated labels at render
 *  time, same pattern as Agents.usage's chartData mapping. */

export interface UsageCallForChart {
  createdAt: string
  mode: string
  costUsd: number | null
}

export interface DailyCostRow {
  /** ISO calendar date (YYYY-MM-DD), caller formats for display. */
  date: string
  chat: number
  caption: number
  video: number
  image: number
}

function categoryFor(mode: string): keyof Omit<DailyCostRow, 'date'> | null {
  if (mode === 'auto_reply' || mode === 'draft') return 'chat'
  if (mode === 'ad_caption') return 'caption'
  if (mode === 'ad_video_storyboard') return 'video'
  if (mode === 'ad_image') return 'image'
  return null
}

/** Sorted ascending by date (oldest first) — a chart reads left-to-right as time. */
export function buildDailyCostSeries(calls: UsageCallForChart[], usdToPenRate: number): DailyCostRow[] {
  const byDate = new Map<string, DailyCostRow>()
  for (const call of calls) {
    if (call.costUsd == null) continue
    const category = categoryFor(call.mode)
    if (!category) continue
    const date = call.createdAt.slice(0, 10)
    const row = byDate.get(date) ?? { date, chat: 0, caption: 0, video: 0, image: 0 }
    row[category] += call.costUsd * usdToPenRate
    byDate.set(date, row)
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date))
}
