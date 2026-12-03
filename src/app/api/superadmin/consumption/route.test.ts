import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  state: {
    accounts: [] as Record<string, unknown>[],
    logs: [] as Record<string, unknown>[],
    settings: { usd_to_pen_rate: 3.8 } as Record<string, unknown>,
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({ requirePlatformAdmin: h.requirePlatformAdmin }))

function fakeDb() {
  return {
    from(table: string) {
      if (table === 'accounts') {
        return { select: () => ({ order: () => Promise.resolve({ data: h.state.accounts, error: null }) }) }
      }
      if (table === 'ai_usage_log') {
        return { select: () => ({ in: () => Promise.resolve({ data: h.state.logs, error: null }) }) }
      }
      if (table === 'platform_settings') {
        return { select: () => ({ maybeSingle: () => Promise.resolve({ data: h.state.settings, error: null }) }) }
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

vi.mock('@/lib/auth/admin-client', () => ({ supabaseAdmin: () => fakeDb() }))

import { GET } from './route'

beforeEach(() => {
  h.requirePlatformAdmin.mockReset()
  h.requirePlatformAdmin.mockResolvedValue({ userId: 'admin-1' })
  h.state.accounts = [{ id: 'acct-1', name: 'Acme', monthly_fee_pen: 80 }]
  h.state.logs = [
    { account_id: 'acct-1', mode: 'auto_reply', cost_usd: 1, created_at: 'x' },
    { account_id: 'acct-1', mode: 'ad_image', cost_usd: 0.5, created_at: 'x' },
  ]
  h.state.settings = { usd_to_pen_rate: 3.8 }
})

describe('GET /api/superadmin/consumption', () => {
  it('returns 403 for a non-platform-admin', async () => {
    const { ForbiddenError } = await import('@/lib/auth/account')
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await GET()
    expect(res.status).toBe(403)
  })

  it('converts cost to PEN and computes margin against the monthly fee', async () => {
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.accounts[0]).toMatchObject({
      accountId: 'acct-1',
      accountName: 'Acme',
      monthlyFeePen: 80,
      chatCostUsd: 1,
      imageCostUsd: 0.5,
      totalCostUsd: 1.5,
    })
    // 1.5 USD * 3.8 = 5.7 PEN; margin = 80 - 5.7 = 74.3
    expect(body.accounts[0].totalCostPen).toBeCloseTo(5.7, 5)
    expect(body.accounts[0].marginPen).toBeCloseTo(74.3, 5)
    expect(body.usdToPenRate).toBe(3.8)
  })

  it('reports zero cost for an account with no usage rows', async () => {
    h.state.accounts = [{ id: 'acct-2', name: 'Beta', monthly_fee_pen: 80 }]
    const res = await GET()
    const body = await res.json()
    expect(body.accounts[0]).toMatchObject({ totalCostUsd: 0, totalCostPen: 0, marginPen: 80 })
  })
})
