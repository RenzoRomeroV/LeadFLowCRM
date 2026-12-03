import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  ctx: {
    supabase: {} as unknown,
    userId: 'user-1',
    accountId: 'acct-1',
    role: 'viewer' as string,
    account: { id: 'acct-1', name: 'Solmit', leadsWebUserId: 'user-1' as string | null },
  },
  unauthenticated: false,
  reportCalls: [] as unknown[],
  timelineCalls: [] as unknown[],
  timeline: null as unknown,
  fail: false,
}))

vi.mock('@/lib/auth/account', () => {
  class UnauthorizedError extends Error {
    readonly status = 401
  }
  class ForbiddenError extends Error {
    readonly status = 403
  }
  return {
    UnauthorizedError,
    ForbiddenError,
    requireRole: vi.fn(async () => {
      if (h.unauthenticated) throw new UnauthorizedError('no session')
      return h.ctx
    }),
    toErrorResponse: vi.fn((err: { status?: number }) => Response.json({ error: 'auth' }, { status: err.status ?? 500 })),
  }
})

vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})

vi.mock('@/lib/site-tracking/admin-client', () => ({ siteTrackingAdmin: () => ({ admin: true }) }))

vi.mock('@/lib/site-tracking/visitors', () => ({
  getVisitorsReport: vi.fn(async (_db: unknown, args: unknown) => {
    if (h.fail) throw new Error('relation "site_sessions" does not exist')
    h.reportCalls.push(args)
    return { kpis: { onlineNow: 1 } }
  }),
  getSessionTimeline: vi.fn(async (_db: unknown, args: unknown) => {
    h.timelineCalls.push(args)
    return h.timeline
  }),
}))

import { GET } from './route'
import { GET as GET_VISIT } from './[sessionId]/route'

const SID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'

function get(qs = '') {
  return GET(new Request(`https://x.test/api/tracking-solmit/visitors${qs}`))
}

function getVisit(id: string) {
  return GET_VISIT(new Request(`https://x.test/api/tracking-solmit/visitors/${id}`), {
    params: Promise.resolve({ sessionId: id }),
  })
}

beforeEach(() => {
  h.ctx.userId = 'user-1'
  h.ctx.account = { id: 'acct-1', name: 'Solmit', leadsWebUserId: 'user-1' }
  h.unauthenticated = false
  h.reportCalls = []
  h.timelineCalls = []
  h.timeline = { session: { id: SID }, events: [], truncated: false }
  h.fail = false
})

describe('GET /api/tracking-solmit/visitors', () => {
  it('401 without a session', async () => {
    h.unauthenticated = true
    expect((await get()).status).toBe(401)
  })

  it('403 for anyone but the designated Leads Web user', async () => {
    h.ctx.userId = 'owner-user'
    expect((await get()).status).toBe(403)
    h.ctx.account = { id: 'acct-1', name: 'Solmit', leadsWebUserId: null }
    expect((await get()).status).toBe(403)
    expect(h.reportCalls).toHaveLength(0)
  })

  it('returns the report for the range and page, scoped to the account', async () => {
    const res = await get('?from=2026-11-01&to=2026-11-30&page=2')
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.json()).toEqual({ kpis: { onlineNow: 1 } })
    expect(h.reportCalls[0]).toEqual({
      accountId: 'acct-1',
      range: { from: '2026-11-01', to: '2026-11-30', days: 30 },
      page: 2,
    })
  })

  it('defaults to page 1', async () => {
    await get('?from=2026-11-01&to=2026-11-30')
    expect(h.reportCalls[0]).toMatchObject({ page: 1 })
  })

  it('400 for a bad range or page', async () => {
    expect((await get('?from=2026-11-30&to=2026-11-01')).status).toBe(400)
    for (const page of ['0', '-1', '1.5', 'abc']) {
      expect((await get(`?from=2026-11-01&to=2026-11-30&page=${page}`)).status).toBe(400)
    }
  })

  it('500 without internals when the data layer fails', async () => {
    h.fail = true
    const res = await get('?from=2026-11-01&to=2026-11-30')
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('site_sessions')
  })
})

describe('GET /api/tracking-solmit/visitors/[sessionId]', () => {
  it('same gate as the module', async () => {
    h.ctx.userId = 'someone-else'
    expect((await getVisit(SID)).status).toBe(403)
    expect(h.timelineCalls).toHaveLength(0)
  })

  it('returns the timeline scoped to the account', async () => {
    const res = await getVisit(SID.toUpperCase())
    expect(res.status).toBe(200)
    expect(h.timelineCalls[0]).toEqual({ accountId: 'acct-1', sessionId: SID })
  })

  it('404 for a malformed id or a session of another account', async () => {
    expect((await getVisit('nope')).status).toBe(404)
    h.timeline = null
    expect((await getVisit(SID)).status).toBe(404)
  })
})
