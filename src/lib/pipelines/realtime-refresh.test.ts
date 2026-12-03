import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCoalescedRefresh } from './realtime-refresh'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

// The Pipelines board reloads itself when deals change (the bot creates or
// moves one), so the user sees cards appear and move without pressing F5.
describe('createCoalescedRefresh', () => {
  afterEach(() => vi.useRealTimers())

  it('runs once for a burst of changes, after the quiet period', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const r = createCoalescedRefresh(refresh, 400)
    r.trigger()
    r.trigger()
    r.trigger()
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('cancel() drops a pending refresh (e.g. on unmount or pipeline change)', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const r = createCoalescedRefresh(refresh, 400)
    r.trigger()
    r.cancel()
    vi.advanceTimersByTime(1000)
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe('pipeline realtime wiring', () => {
  it('migration 098 adds deals to the supabase_realtime publication (idempotent)', () => {
    const sql = read('supabase/migrations/098_deals_realtime.sql')
    expect(sql).toMatch(/pg_publication_tables/i)
    expect(sql).toMatch(/alter publication supabase_realtime add table deals/i)
  })

  it('the hook listens to deals of the open pipeline only', () => {
    const src = read('src/hooks/use-pipeline-realtime.ts')
    expect(src).toMatch(/postgres_changes/)
    expect(src).toMatch(/table:\s*["']deals["']/)
    expect(src).toMatch(/pipeline_id=eq\./)
  })

  it('the Pipelines page uses it', () => {
    expect(read('src/app/(dashboard)/pipelines/page.tsx')).toMatch(/usePipelineRealtime\(/)
  })
})
