import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  purge: vi.fn(),
  due: [] as unknown[],
}))

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      lte: () => chain,
      order: () => chain,
      limit: async () => ({ data: h.due, error: null }),
    }
    return { from: () => chain }
  },
}))

vi.mock('@/lib/automations/engine', () => ({
  claimPendingExecution: vi.fn(async () => true),
  expireAwaitingReplies: vi.fn(async () => 0),
  requeueStalledExecutions: vi.fn(async () => 0),
  resumePendingExecution: vi.fn(async () => undefined),
}))

vi.mock('@/lib/automations/no-reply-sweep', () => ({
  sweepNoReplyTimeouts: vi.fn(async () => ({ fired: 0 })),
}))

vi.mock('@/lib/site-tracking/retention', () => ({
  purgeOldSiteTracking: h.purge,
}))

import { GET } from './route'

const ORIGINAL = process.env.AUTOMATION_CRON_SECRET

function get(secret?: string) {
  return GET(
    new Request('https://x.test/api/automations/cron', {
      headers: secret ? { 'x-cron-secret': secret } : {},
    }),
  )
}

beforeEach(() => {
  process.env.AUTOMATION_CRON_SECRET = 'cron-secret'
  h.due = []
  h.purge.mockReset()
  h.purge.mockResolvedValue({ ran: true, events: 3, sessions: 1 })
})

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.AUTOMATION_CRON_SECRET
  else process.env.AUTOMATION_CRON_SECRET = ORIGINAL
})

describe('GET /api/automations/cron — site tracking retention', () => {
  it('keeps its auth: no secret, no sweep', async () => {
    expect((await get()).status).toBe(401)
    expect((await get('wrong-secret')).status).toBe(401)
    expect(h.purge).not.toHaveBeenCalled()
  })

  it('runs the retention sweep and reports it as an added field', async () => {
    const res = await get('cron-secret')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      processed: 0,
      expired: 0,
      requeued: 0,
      noReply: { fired: 0 },
      siteTracking: { ran: true, events: 3, sessions: 1 },
    })
    expect(h.purge).toHaveBeenCalledTimes(1)
  })
})
