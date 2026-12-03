import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  recordPlatformAdminAction: vi.fn(),
  state: {
    settings: { usd_to_pen_rate: 3.8 } as Record<string, unknown>,
    updatedRows: [] as Record<string, unknown>[],
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: h.requirePlatformAdmin,
  recordPlatformAdminAction: h.recordPlatformAdminAction,
}))

function fakeDb() {
  return {
    from(table: string) {
      if (table !== 'platform_settings') throw new Error(`unexpected table: ${table}`)
      const chain: Record<string, unknown> = {
        select: () => chain,
        maybeSingle: () => Promise.resolve({ data: h.state.settings, error: null }),
        update: (payload: Record<string, unknown>) => {
          h.state.updatedRows.push(payload)
          h.state.settings = { ...h.state.settings, ...payload }
          return chain
        },
        eq: () => chain,
      }
      return chain
    },
  }
}

vi.mock('@/lib/auth/admin-client', () => ({ supabaseAdmin: () => fakeDb() }))

import { GET, PATCH } from './route'

function patchRequest(body: Record<string, unknown>) {
  return new Request('https://x.test', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  h.requirePlatformAdmin.mockReset()
  h.requirePlatformAdmin.mockResolvedValue({ userId: 'admin-1' })
  h.recordPlatformAdminAction.mockReset()
  h.state.settings = { usd_to_pen_rate: 3.8 }
  h.state.updatedRows = []
})

describe('GET /api/superadmin/settings', () => {
  it('returns the usd_to_pen_rate', async () => {
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ usdToPenRate: 3.8 })
  })
})

describe('PATCH /api/superadmin/settings', () => {
  it('updates the rate and records the action', async () => {
    const res = await PATCH(patchRequest({ usd_to_pen_rate: 3.9 }))
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ usd_to_pen_rate: 3.9 })
    expect(h.recordPlatformAdminAction).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: 'admin-1', action: 'update_usd_to_pen_rate' }),
    )
  })

  it('rejects a non-positive rate', async () => {
    const res = await PATCH(patchRequest({ usd_to_pen_rate: 0 }))
    expect(res.status).toBe(400)
    expect(h.state.updatedRows).toHaveLength(0)
  })
})
