import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requireRole: vi.fn(),
  state: {
    upserted: [] as Record<string, unknown>[],
    upsertResult: null as Record<string, unknown> | null,
  },
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: h.requireRole,
  toErrorResponse: vi.fn((err: { status?: number; message?: string }) =>
    Response.json({ error: err?.message ?? 'auth' }, { status: err?.status ?? 403 }),
  ),
}))

function fakeSupabase() {
  return {
    from(table: string) {
      if (table !== 'ad_spend') throw new Error(`unexpected table: ${table}`)
      return {
        upsert: (row: Record<string, unknown>, _options: unknown) => {
          h.state.upserted.push(row)
          return {
            select: () => ({
              single: () => Promise.resolve({ data: h.state.upsertResult ?? row, error: null }),
            }),
          }
        },
      }
    },
  }
}

import { PATCH } from './route'

function req(body: Record<string, unknown>) {
  return new Request('https://x.test', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  h.requireRole.mockReset()
  h.requireRole.mockResolvedValue({ supabase: fakeSupabase(), accountId: 'acct-1', userId: 'user-1' })
  h.state.upserted = []
  h.state.upsertResult = null
})

describe('PATCH /api/publicidad/ad-spend', () => {
  it('returns 403 when the role check throws', async () => {
    class ForbiddenLike extends Error {
      status = 403
    }
    h.requireRole.mockRejectedValue(new ForbiddenLike('Insufficient role'))
    const res = await PATCH(req({ ad_id: 'ad-1', amount: 100 }))
    expect(res.status).toBe(403)
    expect(h.state.upserted).toHaveLength(0)
  })

  it('rejects a missing ad_id', async () => {
    const res = await PATCH(req({ amount: 100 }))
    expect(res.status).toBe(400)
    expect(h.state.upserted).toHaveLength(0)
  })

  it('rejects a negative amount', async () => {
    const res = await PATCH(req({ ad_id: 'ad-1', amount: -5 }))
    expect(res.status).toBe(400)
    expect(h.state.upserted).toHaveLength(0)
  })

  it('rejects a non-numeric amount', async () => {
    const res = await PATCH(req({ ad_id: 'ad-1', amount: 'lots' }))
    expect(res.status).toBe(400)
    expect(h.state.upserted).toHaveLength(0)
  })

  it('upserts on (account_id, ad_id) and returns the saved row', async () => {
    h.state.upsertResult = { ad_id: 'ad-1', label: 'Campaña X', amount: 100 }
    const res = await PATCH(req({ ad_id: 'ad-1', amount: 100, label: 'Campaña X' }))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(h.state.upserted[0]).toMatchObject({ account_id: 'acct-1', ad_id: 'ad-1', amount: 100, label: 'Campaña X' })
    expect(body).toMatchObject({ adId: 'ad-1', label: 'Campaña X', amount: 100 })
  })

  it('omits label from the upsert payload when not provided, rather than overwriting it with null', async () => {
    h.state.upsertResult = { ad_id: 'ad-1', label: null, amount: 75 }
    await PATCH(req({ ad_id: 'ad-1', amount: 75 }))
    expect(h.state.upserted[0]).not.toHaveProperty('label')
  })
})
