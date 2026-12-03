import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  state: {
    logs: [] as Record<string, unknown>[],
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({ requirePlatformAdmin: h.requirePlatformAdmin }))

function fakeDb() {
  return {
    from(table: string) {
      if (table === 'ai_usage_log') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: () => Promise.resolve({ data: h.state.logs, error: null }),
              }),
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

const params = (id = 'acct-1') => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  h.requirePlatformAdmin.mockReset()
  h.requirePlatformAdmin.mockResolvedValue({ userId: 'admin-1' })
  h.state.logs = [
    { id: 'log-1', mode: 'auto_reply', provider: 'openai', model: 'gpt-5.4-mini', cost_usd: 0.01, created_at: 'x' },
  ]
})

describe('GET /api/superadmin/accounts/[id]/consumption', () => {
  it('returns 403 for a non-platform-admin', async () => {
    const { ForbiddenError } = await import('@/lib/auth/account')
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await GET(new Request('https://x.test'), params())
    expect(res.status).toBe(403)
  })

  it('returns the itemized ai_usage_log rows for the account', async () => {
    const res = await GET(new Request('https://x.test'), params())
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.calls).toEqual([
      { id: 'log-1', mode: 'auto_reply', provider: 'openai', model: 'gpt-5.4-mini', costUsd: 0.01, createdAt: 'x' },
    ])
  })
})
