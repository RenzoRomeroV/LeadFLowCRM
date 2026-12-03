import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  state: {
    accounts: [] as Record<string, unknown>[],
    // Per-account counts, keyed the same way the route calls them.
    messageCounts: {} as Record<string, number>,
    contactCounts: {} as Record<string, number>,
    wonDealCounts: {} as Record<string, number>,
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({ requirePlatformAdmin: h.requirePlatformAdmin }))

function fakeDb() {
  return {
    from(table: string) {
      if (table === 'accounts') {
        return { select: () => ({ order: () => Promise.resolve({ data: h.state.accounts, error: null }) }) }
      }
      if (table === 'messages') {
        return {
          select: () => ({
            eq: (_col: string, accountId: string) =>
              Promise.resolve({ count: h.state.messageCounts[accountId] ?? 0, error: null }),
          }),
        }
      }
      if (table === 'contacts') {
        return {
          select: () => ({
            eq: (_col: string, accountId: string) =>
              Promise.resolve({ count: h.state.contactCounts[accountId] ?? 0, error: null }),
          }),
        }
      }
      if (table === 'deals') {
        return {
          select: () => ({
            eq: (_col: string, accountId: string) => ({
              eq: () => Promise.resolve({ count: h.state.wonDealCounts[accountId] ?? 0, error: null }),
            }),
          }),
        }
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
  h.state.accounts = [
    { id: 'acct-1', name: 'Acme' },
    { id: 'acct-2', name: 'Beta' },
  ]
  h.state.messageCounts = { 'acct-1': 2 }
  h.state.contactCounts = { 'acct-1': 1 }
  h.state.wonDealCounts = { 'acct-1': 2 }
})

describe('GET /api/superadmin/statistics', () => {
  it('returns 403 for a non-platform-admin', async () => {
    const { ForbiddenError } = await import('@/lib/auth/account')
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await GET()
    expect(res.status).toBe(403)
  })

  it('ranks accounts by message count, with contact and won-deal counts alongside', async () => {
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.accounts[0]).toMatchObject({
      accountId: 'acct-1',
      accountName: 'Acme',
      messageCount: 2,
      contactCount: 1,
      wonDealsCount: 2,
    })
    expect(body.accounts[1]).toMatchObject({ accountId: 'acct-2', messageCount: 0 })
  })
})
