import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ForbiddenError } from '@/lib/auth/account'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  recordPlatformAdminAction: vi.fn(),
  getUserById: vi.fn(),
  generateLink: vi.fn(),
  account: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: h.requirePlatformAdmin,
  recordPlatformAdminAction: h.recordPlatformAdminAction,
}))

vi.mock('@/lib/auth/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      if (table !== 'accounts') throw new Error(`unexpected table: ${table}`)
      return {
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: h.account, error: null }) }) }),
      }
    },
    auth: { admin: { getUserById: h.getUserById, generateLink: h.generateLink } },
  }),
}))

import { POST } from './route'

const params = (id = 'acct-1') => ({ params: Promise.resolve({ id }) })
const call = () => POST(new Request('https://x.test', { method: 'POST' }), params())

beforeEach(() => {
  h.requirePlatformAdmin.mockReset().mockResolvedValue({ userId: 'admin-1' })
  h.recordPlatformAdminAction.mockReset().mockResolvedValue(undefined)
  h.getUserById.mockReset().mockResolvedValue({ data: { user: { id: 'owner-1', email: 'gabo@example.com' } }, error: null })
  h.generateLink.mockReset().mockResolvedValue({ data: { properties: { hashed_token: 'hash-abc' } }, error: null })
  h.account = { id: 'acct-1', owner_user_id: 'owner-1' }
})

describe('POST /api/superadmin/accounts/[id]/login-as', () => {
  it("returns a one-time link into the owner's account and audits it", async () => {
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: '/impersonate#link=hash-abc', email: 'gabo@example.com' })
    expect(h.generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'gabo@example.com' })
    expect(h.recordPlatformAdminAction).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: 'admin-1', action: 'login_as', targetAccountId: 'acct-1' }),
    )
  })

  it('is refused to anyone who is not a platform admin', async () => {
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError('nope'))
    const res = await call()
    expect(res.status).toBe(403)
    expect(h.generateLink).not.toHaveBeenCalled()
  })

  it('404s for an unknown account or owner', async () => {
    h.account = null
    expect((await call()).status).toBe(404)
    h.account = { id: 'acct-1', owner_user_id: 'owner-1' }
    h.getUserById.mockResolvedValue({ data: { user: null }, error: { message: 'not found' } })
    expect((await call()).status).toBe(404)
    expect(h.generateLink).not.toHaveBeenCalled()
  })

  it('502s when the login link cannot be generated', async () => {
    h.generateLink.mockResolvedValue({ data: null, error: { message: 'boom' } })
    expect((await call()).status).toBe(502)
    expect(h.recordPlatformAdminAction).not.toHaveBeenCalled()
  })
})
