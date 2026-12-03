import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  getPhoneNumberHealth: vi.fn(),
  state: {
    accounts: [] as { id: string; name: string }[],
    configs: [] as Record<string, unknown>[],
    aiLogs: [] as { account_id: string; created_at: string }[],
    lastInbound: {} as Record<string, { created_at: string } | null>,
    failedCount: {} as Record<string, number>,
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({ requirePlatformAdmin: h.requirePlatformAdmin }))
vi.mock('@/lib/whatsapp/meta-api', () => ({ getPhoneNumberHealth: h.getPhoneNumberHealth }))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (v: string) => `decrypted(${v})` }))

function fakeDb() {
  return {
    from(table: string) {
      if (table === 'accounts') {
        return { select: () => ({ order: () => Promise.resolve({ data: h.state.accounts, error: null }) }) }
      }
      if (table === 'whatsapp_config') {
        return {
          select: () => ({
            in: () => Promise.resolve({ data: h.state.configs, error: null }),
          }),
        }
      }
      if (table === 'ai_usage_log') {
        return {
          select: () => ({
            in: () => ({
              order: () => Promise.resolve({ data: h.state.aiLogs, error: null }),
            }),
          }),
        }
      }
      if (table === 'messages') {
        let capturedAccountId: string | undefined
        const chain: Record<string, unknown> = {
          eq: (col: string, val: string) => {
            if (col === 'conversations.account_id') capturedAccountId = val
            return chain
          },
          gte: () =>
            Promise.resolve({ count: h.state.failedCount[capturedAccountId ?? ''] ?? 0, error: null }),
          order: () => ({
            limit: () => ({
              maybeSingle: () =>
                Promise.resolve({ data: h.state.lastInbound[capturedAccountId ?? ''] ?? null, error: null }),
            }),
          }),
        }
        return { select: () => chain }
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
  h.getPhoneNumberHealth.mockReset()
  h.state.accounts = [
    { id: 'acct-1', name: 'Acme' },
    { id: 'acct-2', name: 'Beta Co' },
  ]
  h.state.configs = [
    { account_id: 'acct-1', phone_number_id: 'pn-1', access_token: 'enc-1', status: 'connected' },
  ]
  h.state.aiLogs = [{ account_id: 'acct-1', created_at: '2026-06-01T00:00:00.000Z' }]
  h.state.lastInbound = { 'acct-1': { created_at: '2026-06-02T00:00:00.000Z' } }
  h.state.failedCount = { 'acct-1': 3 }
})

describe('GET /api/superadmin/health', () => {
  it('returns 403 for a non-platform-admin', async () => {
    const { ForbiddenError } = await import('@/lib/auth/account')
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await GET()
    expect(res.status).toBe(403)
  })

  it('reports disconnected for an account with no whatsapp_config row', async () => {
    const res = await GET()
    const body = await res.json()
    const beta = body.accounts.find((a: { accountId: string }) => a.accountId === 'acct-2')
    expect(beta).toMatchObject({ whatsapp: 'disconnected', displayPhoneNumber: null })
  })

  it('reports connected + quality + last AI reply for a healthy connected account', async () => {
    h.getPhoneNumberHealth.mockResolvedValue({
      display_phone_number: '+1 555 0100',
      quality_rating: 'GREEN',
    })
    const res = await GET()
    const body = await res.json()
    const acme = body.accounts.find((a: { accountId: string }) => a.accountId === 'acct-1')
    expect(acme).toMatchObject({
      whatsapp: 'connected',
      displayPhoneNumber: '+1 555 0100',
      quality: 'GREEN',
      lastAiReplyAt: '2026-06-01T00:00:00.000Z',
      lastInboundMessageAt: '2026-06-02T00:00:00.000Z',
      failedMessageCount24h: 3,
    })
  })

  it('reports null lastInboundMessageAt and 0 failedMessageCount24h for an account with no message activity', async () => {
    const res = await GET()
    const body = await res.json()
    const beta = body.accounts.find((a: { accountId: string }) => a.accountId === 'acct-2')
    expect(beta).toMatchObject({ lastInboundMessageAt: null, failedMessageCount24h: 0 })
  })

  it('reports unavailable (not a crash) when the live Meta health check fails', async () => {
    h.getPhoneNumberHealth.mockRejectedValue(new Error('Meta API error: 500'))
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    const acme = body.accounts.find((a: { accountId: string }) => a.accountId === 'acct-1')
    expect(acme.whatsapp).toBe('unavailable')
  })
})
