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
  configured: true,
  report: null as unknown,
  reportCalls: [] as unknown[],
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
    toErrorResponse: vi.fn((err: { status?: number }) =>
      Response.json({ error: 'auth' }, { status: err.status ?? 500 }),
    ),
  }
})

vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})

vi.mock('@/lib/ga4/client', () => ({
  isGa4Configured: () => h.configured,
}))

vi.mock('@/lib/tracking-solmit/service', () => ({
  getTrackingReport: vi.fn(async (args: unknown) => {
    h.reportCalls.push(args)
    return h.report
  }),
}))

import { GET } from './route'

function get(qs = '') {
  return GET(new Request(`https://x.test/api/tracking-solmit${qs}`))
}

beforeEach(() => {
  h.ctx.userId = 'user-1'
  h.ctx.account = { id: 'acct-1', name: 'Solmit', leadsWebUserId: 'user-1' }
  h.unauthenticated = false
  h.configured = true
  h.report = { failed: [], ga: { ok: true }, crm: { count: 1 } }
  h.reportCalls = []
})

describe('GET /api/tracking-solmit', () => {
  it('401 without a session', async () => {
    h.unauthenticated = true
    expect((await get()).status).toBe(401)
  })

  it('403 for anyone but the designated Leads Web user (including the owner)', async () => {
    h.ctx.userId = 'owner-user'
    h.ctx.role = 'owner'
    expect((await get()).status).toBe(403)
  })

  it('403 when the account has no Leads Web user', async () => {
    h.ctx.account = { id: 'acct-1', name: 'Solmit', leadsWebUserId: null }
    expect((await get()).status).toBe(403)
  })

  it('501 not_configured when GA4 env vars are missing', async () => {
    h.configured = false
    const res = await get()
    expect(res.status).toBe(501)
    expect(await res.json()).toEqual({ error: 'not_configured' })
    expect(h.reportCalls).toHaveLength(0)
  })

  it('400 for an invalid range', async () => {
    const res = await get('?from=2026-11-30&to=2026-11-01')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'from_after_to' })
  })

  it('400 for a range longer than 365 days', async () => {
    const res = await get('?from=2020-01-01&to=2026-11-01')
    expect(res.status).toBe(400)
  })

  it('returns the report for the requested range, scoped to the caller account', async () => {
    const res = await get('?from=2026-11-01&to=2026-11-07')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(h.report)
    expect(h.reportCalls[0]).toMatchObject({
      accountId: 'acct-1',
      range: { from: '2026-11-01', to: '2026-11-07', days: 7 },
    })
  })

  it('passes partial results through with 200 and the failed sections flagged', async () => {
    h.report = { failed: [{ section: 'ga', code: 'quota' }], ga: null, crm: { count: 2 } }
    const res = await get('?from=2026-11-01&to=2026-11-07')
    expect(res.status).toBe(200)
    expect((await res.json()).failed).toEqual([{ section: 'ga', code: 'quota' }])
  })

  it('500 without leaking details when the report itself throws', async () => {
    h.report = Promise.reject(new Error('secret internals'))
    const res = await get()
    expect(res.status).toBe(500)
    expect(JSON.stringify(await res.json())).not.toContain('secret')
  })
})
