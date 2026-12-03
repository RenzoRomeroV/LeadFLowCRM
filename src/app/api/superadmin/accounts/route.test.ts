import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  recordPlatformAdminAction: vi.fn(),
  createUser: vi.fn(),
  state: {
    accounts: [] as Record<string, unknown>[],
    profiles: [] as Record<string, unknown>[],
    createdAccountRow: null as Record<string, unknown> | null,
    updatedRows: [] as Record<string, unknown>[],
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: h.requirePlatformAdmin,
  recordPlatformAdminAction: h.recordPlatformAdminAction,
}))

const { ForbiddenError } = await import('@/lib/auth/account')

function fakeDb() {
  return {
    auth: { admin: { createUser: h.createUser } },
    from(table: string) {
      if (table === 'accounts') {
        return {
          select: () => ({
            order: () => Promise.resolve({ data: h.state.accounts, error: null }),
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: h.state.createdAccountRow, error: null }),
            }),
          }),
          update: (payload: Record<string, unknown>) => {
            h.state.updatedRows.push(payload)
            return { eq: () => Promise.resolve({ error: null }) }
          },
        }
      }
      if (table === 'profiles') {
        const chain: Record<string, unknown> = {
          select: () => chain,
          in: () => Promise.resolve({ data: h.state.profiles, error: null }),
        }
        return chain
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

vi.mock('@/lib/auth/admin-client', () => ({ supabaseAdmin: () => fakeDb() }))

import { GET, POST } from './route'

function postRequest(body: Record<string, unknown>) {
  return new Request('https://x.test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  h.requirePlatformAdmin.mockReset()
  h.requirePlatformAdmin.mockResolvedValue({ userId: 'admin-1' })
  h.recordPlatformAdminAction.mockReset()
  h.createUser.mockReset()
  h.createUser.mockResolvedValue({ data: { user: { id: 'new-user-1' } }, error: null })
  h.state.accounts = [
    {
      id: 'acct-1',
      name: 'Acme',
      owner_user_id: 'owner-1',
      created_at: '2026-01-01T00:00:00.000Z',
      suspended_at: null,
      deleted_at: null,
    },
  ]
  h.state.profiles = [
    { account_id: 'acct-1', user_id: 'owner-1', email: 'owner@example.com' },
    { account_id: 'acct-1', user_id: 'member-2', email: 'member2@example.com' },
  ]
  h.state.createdAccountRow = { id: 'new-acct-1' }
  h.state.updatedRows = []
})

describe('GET /api/superadmin/accounts', () => {
  it('returns 403 for a non-platform-admin', async () => {
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await GET()
    expect(res.status).toBe(403)
  })

  it('lists accounts with owner email and member count', async () => {
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.accounts).toEqual([
      {
        id: 'acct-1',
        name: 'Acme',
        ownerEmail: 'owner@example.com',
        memberCount: 2,
        createdAt: '2026-01-01T00:00:00.000Z',
        suspendedAt: null,
        deletedAt: null,
      },
    ])
  })
})

describe('POST /api/superadmin/accounts', () => {
  it('returns 403 for a non-platform-admin without creating a user', async () => {
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await POST(postRequest({ name: 'Acme', ownerEmail: 'owner@acme.test' }))
    expect(res.status).toBe(403)
    expect(h.createUser).not.toHaveBeenCalled()
  })

  it('rejects a missing name', async () => {
    const res = await POST(postRequest({ name: '', ownerEmail: 'owner@acme.test' }))
    expect(res.status).toBe(400)
    expect(h.createUser).not.toHaveBeenCalled()
  })

  it('rejects an invalid email', async () => {
    const res = await POST(postRequest({ name: 'Acme', ownerEmail: 'not-an-email' }))
    expect(res.status).toBe(400)
    expect(h.createUser).not.toHaveBeenCalled()
  })

  it('creates the auth user, names the account, sets mfa_required, and returns the temp password once', async () => {
    const res = await POST(postRequest({ name: 'Acme Nuevo', ownerEmail: 'owner@acme.test' }))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(h.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'owner@acme.test', email_confirm: true }),
    )
    expect(h.state.updatedRows[0]).toMatchObject({ name: 'Acme Nuevo', mfa_required: true })
    expect(body).toMatchObject({ accountId: 'new-acct-1', name: 'Acme Nuevo', ownerEmail: 'owner@acme.test' })
    expect(typeof body.tempPassword).toBe('string')
    expect(body.tempPassword.length).toBeGreaterThan(10)
    expect(h.recordPlatformAdminAction).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: 'admin-1', action: 'create_account', targetAccountId: 'new-acct-1' }),
    )
  })

  it('returns 409 when createUser fails (e.g. email already registered)', async () => {
    h.createUser.mockResolvedValue({ data: null, error: { message: 'already registered' } })
    const res = await POST(postRequest({ name: 'Acme', ownerEmail: 'owner@acme.test' }))
    expect(res.status).toBe(409)
    expect(h.state.updatedRows).toHaveLength(0)
  })
})
