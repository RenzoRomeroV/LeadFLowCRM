import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { publishSocialPost } from '@/lib/social/publish-post'

// Same headroom reasoning as /api/publicidad/publish — a batch can
// include an Instagram video/image container poll per post.
export const maxDuration = 90

const SWEEP_LIMIT = 20
// Stop STARTING new posts once this much wall-clock time has elapsed,
// leaving headroom under `maxDuration` for the post already in flight
// to finish (found in review: batching up to 20 posts, each with up to
// a ~60s Instagram container poll, could blow the 90s budget mid-post —
// a timeout there, after Meta accepts the call but before the result is
// written, risks a duplicate on the next sweep). Any due posts left
// over are simply picked up by the next scheduled run.
const SWEEP_TIME_BUDGET_MS = 60_000

/**
 * Publish due scheduled posts (RQ2026-1001 Fase D).
 *
 * Meant to be hit on a schedule (Vercel Cron / GitHub Actions / external
 * pinger) — requires a shared secret via the `x-cron-secret` header,
 * matching `AUTOMATION_CRON_SECRET` (reused from the automations/flows
 * crons so operators only provision one secret; see
 * src/app/api/automations/cron/route.ts).
 *
 * Claiming lives inside `publishSocialPost` itself (not here) — it's
 * the same function the manual "Publicar ahora" route calls, so a
 * manual click racing this sweep on the same post is covered by the
 * same atomic claim, not just two sweep runs racing each other.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = supabaseAdmin()
  const now = new Date()

  const { data: due, error } = await admin
    .from('social_posts')
    .select('id, account_id')
    .eq('status', 'draft')
    .not('scheduled_at', 'is', null)
    .lte('scheduled_at', now.toISOString())
    .order('scheduled_at', { ascending: true })
    .limit(SWEEP_LIMIT)

  if (error) {
    console.error('[publicidad-sweep] due-posts scan failed:', error.message)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!due || due.length === 0) {
    return NextResponse.json({ processed: 0, published: 0, failed: 0, inProgress: 0 })
  }

  const loopStartedAt = Date.now()
  let processed = 0
  let published = 0
  let failed = 0
  let inProgress = 0

  for (const row of due as { id: string; account_id: string }[]) {
    if (Date.now() - loopStartedAt > SWEEP_TIME_BUDGET_MS) break

    try {
      const outcome = await publishSocialPost(admin, row.account_id, row.id)
      switch (outcome.kind) {
        case 'ok':
          processed++
          if (outcome.status === 'published') published++
          else failed++
          break
        case 'in_progress':
          // Another sweep run or a manual click already has it.
          inProgress++
          break
        case 'not_found':
        case 'no_platform_selected':
          // Nothing retryable — already marked (or there's nothing to
          // mark); don't count it as processed.
          break
      }
    } catch (err) {
      console.error(`[publicidad-sweep] publish failed for post ${row.id}:`, err)
      processed++
      failed++
    }
  }

  return NextResponse.json({ processed, published, failed, inProgress })
}
