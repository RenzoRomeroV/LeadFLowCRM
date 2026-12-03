import { beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetRetentionForTests, purgeOldSiteTracking, RETENTION_DAYS } from './retention'

const NOW = new Date('2026-11-30T15:00:00Z')

function rpcDb(result: { data: unknown; error: unknown } | 'throw') {
  const rpc = vi.fn(async () => {
    if (result === 'throw') throw new Error('network')
    return result
  })
  return { db: { rpc } as never, rpc }
}

beforeEach(() => {
  __resetRetentionForTests()
})

describe('purgeOldSiteTracking', () => {
  it('deletes events and sessions older than 90 days, batch-limited', async () => {
    const { db, rpc } = rpcDb({ data: { events: 120, sessions: 7 }, error: null })
    expect(await purgeOldSiteTracking(db, NOW)).toEqual({ ran: true, events: 120, sessions: 7 })
    expect(RETENTION_DAYS).toBe(90)
    expect(rpc).toHaveBeenCalledWith('site_tracking_purge', {
      p_before: new Date(NOW.getTime() - 90 * 86_400_000).toISOString(),
      p_limit: 5000,
    })
  })

  it('runs at most once an hour per process (the cron fires every minute)', async () => {
    const { db, rpc } = rpcDb({ data: { events: 0, sessions: 0 }, error: null })
    await purgeOldSiteTracking(db, NOW)
    expect(await purgeOldSiteTracking(db, new Date(NOW.getTime() + 30 * 60_000))).toEqual({ ran: false })
    expect(rpc).toHaveBeenCalledTimes(1)
    await purgeOldSiteTracking(db, new Date(NOW.getTime() + 61 * 60_000))
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('runs again sooner when a full batch was deleted (more is waiting)', async () => {
    const { db, rpc } = rpcDb({ data: { events: 5000, sessions: 0 }, error: null })
    await purgeOldSiteTracking(db, NOW)
    await purgeOldSiteTracking(db, new Date(NOW.getTime() + 60_000))
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('never throws and reports the error', async () => {
    expect(await purgeOldSiteTracking(rpcDb({ data: null, error: { message: 'missing fn' } }).db, NOW)).toEqual({
      ran: true,
      error: 'missing fn',
    })
    __resetRetentionForTests()
    expect(await purgeOldSiteTracking(rpcDb('throw').db, NOW)).toEqual({ ran: true, error: 'network' })
  })
})
