import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  recordPlatformAdminAction: vi.fn(),
  sendEmail: vi.fn(),
  state: {
    account: null as Record<string, unknown> | null,
    ownerProfile: null as Record<string, unknown> | null,
    logs: [] as Record<string, unknown>[],
    settings: { usd_to_pen_rate: 3.8 } as Record<string, unknown>,
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: h.requirePlatformAdmin,
  recordPlatformAdminAction: h.recordPlatformAdminAction,
}))
vi.mock('@/lib/email/resend', () => ({ sendEmail: h.sendEmail }))

function fakeDb() {
  return {
    from(table: string) {
      if (table === 'accounts') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: () => Promise.resolve({ data: h.state.account, error: null }) }),
          }),
        }
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: () => Promise.resolve({ data: h.state.ownerProfile, error: null }) }),
          }),
        }
      }
      if (table === 'ai_usage_log') {
        return { select: () => ({ eq: () => Promise.resolve({ data: h.state.logs, error: null }) }) }
      }
      if (table === 'platform_settings') {
        return { select: () => ({ maybeSingle: () => Promise.resolve({ data: h.state.settings, error: null }) }) }
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

vi.mock('@/lib/auth/admin-client', () => ({ supabaseAdmin: () => fakeDb() }))

import { POST } from './route'

const params = (id = 'acct-1') => ({ params: Promise.resolve({ id }) })
const request = () => new Request('https://x.test', { method: 'POST' })

beforeEach(() => {
  h.requirePlatformAdmin.mockReset()
  h.requirePlatformAdmin.mockResolvedValue({ userId: 'admin-1' })
  h.recordPlatformAdminAction.mockReset()
  h.sendEmail.mockReset()
  h.sendEmail.mockResolvedValue({ id: 'email-1' })
  h.state.account = { id: 'acct-1', name: 'Acme', owner_user_id: 'owner-1', monthly_fee_pen: 80 }
  h.state.ownerProfile = { email: 'owner@example.com' }
  h.state.logs = [{ account_id: 'acct-1', mode: 'auto_reply', cost_usd: 1, created_at: 'x' }]
  h.state.settings = { usd_to_pen_rate: 3.8 }
})

describe('POST /api/superadmin/accounts/[id]/receipt', () => {
  it('returns 404 when the account does not exist', async () => {
    h.state.account = null
    const res = await POST(request(), params())
    expect(res.status).toBe(404)
  })

  it("emails the owner a breakdown and records the action", async () => {
    const res = await POST(request(), params())
    expect(res.status).toBe(200)
    expect(h.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'owner@example.com', subject: expect.stringContaining('Acme') }),
    )
    expect(h.recordPlatformAdminAction).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: 'admin-1', action: 'send_receipt', targetAccountId: 'acct-1' }),
    )
  })

  it('returns 502 when the email fails to send', async () => {
    h.sendEmail.mockRejectedValue(new Error('smtp down'))
    const res = await POST(request(), params())
    expect(res.status).toBe(502)
  })

  it('returns 403 for a non-platform-admin', async () => {
    const { ForbiddenError } = await import('@/lib/auth/account')
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await POST(request(), params())
    expect(res.status).toBe(403)
    expect(h.sendEmail).not.toHaveBeenCalled()
  })
})
