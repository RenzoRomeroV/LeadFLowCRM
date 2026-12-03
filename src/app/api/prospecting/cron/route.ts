import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { processPendingSearches } from '@/lib/prospecting/search-job'
import { runProspectingTick } from '@/lib/prospecting/sender'
import { monthlyPageCap } from '@/lib/prospecting/usage'

export const maxDuration = 60

/** Leaves headroom under maxDuration after the (fast) send tick. */
const SEARCH_BUDGET_MS = 40_000

/**
 * Captador de Clientes, hit every minute by crm-cron with the shared
 * `x-cron-secret` (AUTOMATION_CRON_SECRET, same as the other crons): one
 * drip-send tick (pacing, window, limits and quality pauses live in the
 * sender), then keeps background Google searches moving.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '')
  const expectedBuf = Buffer.from(expected)
  if (supplied.length !== expectedBuf.length || !timingSafeEqual(supplied, expectedBuf)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const admin = supabaseAdmin()
    const tick = await runProspectingTick(admin, new Date())
    const apiKey = process.env.GOOGLE_PLACES_API_KEY
    let searchJobs = 0
    if (apiKey) {
      try {
        searchJobs = (await processPendingSearches(admin, { apiKey, cap: monthlyPageCap(), budgetMs: SEARCH_BUDGET_MS, now: new Date() })).jobs
      } catch (err) {
        console.error('[prospecting-cron] searches failed:', err)
      }
    }
    return NextResponse.json({ ...tick, searchJobs })
  } catch (err) {
    console.error('[prospecting-cron] tick failed:', err)
    return NextResponse.json({ error: 'tick failed' }, { status: 500 })
  }
}
