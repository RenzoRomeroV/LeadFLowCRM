/** Monthly cap of Google page requests per account (Captador searches). */
import type { SupabaseClient } from '@supabase/supabase-js'
import { startOfLocalMonth } from './schedule'

export const DEFAULT_MONTHLY_PAGE_CAP = 300

export function monthlyPageCap(): number {
  const n = Number(process.env.PROSPECTING_MONTHLY_PAGE_CAP)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_MONTHLY_PAGE_CAP
}

/** Google page requests this account made since the local month began. */
export async function monthlyPagesUsed(db: SupabaseClient, accountId: string, now: Date): Promise<number> {
  const { data } = await db
    .from('prospect_searches')
    .select('pages_fetched')
    .eq('account_id', accountId)
    .gte('created_at', startOfLocalMonth('America/Lima', now).toISOString())
  return ((data ?? []) as { pages_fetched: number }[]).reduce((sum, r) => sum + (r.pages_fetched ?? 0), 0)
}
