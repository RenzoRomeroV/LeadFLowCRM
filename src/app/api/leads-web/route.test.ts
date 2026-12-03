import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  ctx: {
    supabase: null as unknown,
    userId: 'user-1',
    accountId: 'acct-1',
    role: 'owner' as string,
    account: { id: 'acct-1', name: 'Acme', leadsWebUserId: 'user-1' as string | null },
  },
  rows: [] as Record<string, unknown>[],
  eqCalls: [] as { column: string; value: unknown }[],
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => h.ctx),
  UnauthorizedError: class UnauthorizedError extends Error {},
  ForbiddenError: class ForbiddenError extends Error {},
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))

vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})

function fakeSupabase() {
  return {
    from(table: string) {
      if (table !== 'landing_leads') throw new Error(`unexpected table: ${table}`)
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          h.eqCalls.push({ column: col, value: val })
          return chain
        },
        ilike: () => chain,
        order: () => Promise.resolve({ data: h.rows, error: null }),
      }
      return chain
    },
  }
}

import { GET } from './route'

function getRequest(qs = '') {
  return new Request(`https://x.test/api/leads-web${qs}`)
}

beforeEach(() => {
  h.ctx.supabase = fakeSupabase()
  h.ctx.account = { id: 'acct-1', name: 'Acme', leadsWebUserId: 'user-1' }
  h.ctx.userId = 'user-1'
  h.rows = [
    { id: 'lead-1', project: 'Koda', name: 'Juana', created_at: '2026-06-20T00:00:00.000Z' },
  ]
  h.eqCalls = []
})

describe('GET /api/leads-web', () => {
  it('returns 403 for any caller who is not the designated leads_web_user_id, including the account owner', async () => {
    h.ctx.userId = 'owner-user'
    h.ctx.role = 'owner'
    const res = await GET(getRequest())
    expect(res.status).toBe(403)
  })

  it('returns 403 when leads_web_user_id is unset', async () => {
    h.ctx.account = { id: 'acct-1', name: 'Acme', leadsWebUserId: null }
    const res = await GET(getRequest())
    expect(res.status).toBe(403)
  })

  it('returns the leads for the designated user', async () => {
    const res = await GET(getRequest())
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.leads).toEqual(h.rows)
    expect(h.eqCalls).toContainEqual({ column: 'account_id', value: 'acct-1' })
  })

  it('filters by ?project=', async () => {
    const res = await GET(getRequest('?project=Koda'))
    expect(res.status).toBe(200)
    expect(h.eqCalls).toContainEqual({ column: 'project', value: 'Koda' })
  })
})
