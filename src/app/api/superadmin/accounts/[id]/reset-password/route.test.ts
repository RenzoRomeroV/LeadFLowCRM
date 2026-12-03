import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  recordPlatformAdminAction: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  state: {
    account: null as Record<string, unknown> | null,
    ownerProfile: null as Record<string, unknown> | null,
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: h.requirePlatformAdmin,
  recordPlatformAdminAction: h.recordPlatformAdminAction,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { resetPasswordForEmail: h.resetPasswordForEmail },
  }),
}))

function fakeAdminDb() {
  return {
    from(table: string) {
      if (table === 'accounts') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: h.state.account, error: null }),
            }),
          }),
        }
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: h.state.ownerProfile, error: null }),
            }),
          }),
        }
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

vi.mock('@/lib/auth/admin-client', () => ({ supabaseAdmin: () => fakeAdminDb() }))

import { POST } from './route'

const params = (id = 'acct-1') => ({ params: Promise.resolve({ id }) })
const request = () => new Request('https://x.test', { method: 'POST' })

beforeEach(() => {
  h.requirePlatformAdmin.mockReset()
  h.requirePlatformAdmin.mockResolvedValue({ userId: 'admin-1' })
  h.recordPlatformAdminAction.mockReset()
  h.resetPasswordForEmail.mockReset()
  h.resetPasswordForEmail.mockResolvedValue({ error: null })
  h.state.account = { id: 'acct-1', owner_user_id: 'owner-1' }
  h.state.ownerProfile = { email: 'owner@example.com' }
})

describe('POST /api/superadmin/accounts/[id]/reset-password', () => {
  it('returns 404 when the account does not exist', async () => {
    h.state.account = null
    const res = await POST(request(), params())
    expect(res.status).toBe(404)
  })

  it("sends a reset email to the account owner's address and records the action", async () => {
    const res = await POST(request(), params())
    expect(res.status).toBe(200)
    expect(h.resetPasswordForEmail).toHaveBeenCalledWith(
      'owner@example.com',
      expect.objectContaining({ redirectTo: expect.any(String) }),
    )
    expect(h.recordPlatformAdminAction).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: 'admin-1', action: 'reset_password', targetAccountId: 'acct-1' }),
    )
  })

  it('returns 502 when Supabase fails to send the email', async () => {
    h.resetPasswordForEmail.mockResolvedValue({ error: { message: 'smtp down' } })
    const res = await POST(request(), params())
    expect(res.status).toBe(502)
  })

  it('returns 403 for a non-platform-admin', async () => {
    const { ForbiddenError } = await import('@/lib/auth/account')
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await POST(request(), params())
    expect(res.status).toBe(403)
    expect(h.resetPasswordForEmail).not.toHaveBeenCalled()
  })
})
