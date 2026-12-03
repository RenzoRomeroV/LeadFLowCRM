import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  recordPlatformAdminAction: vi.fn(),
  state: {
    account: null as Record<string, unknown> | null,
    members: [] as Record<string, unknown>[],
    updatedRows: [] as Record<string, unknown>[],
    updateResult: null as Record<string, unknown> | null,
  },
}))

vi.mock('@/lib/auth/platform-admin', () => ({
  requirePlatformAdmin: h.requirePlatformAdmin,
  recordPlatformAdminAction: h.recordPlatformAdminAction,
}))

function fakeDb() {
  return {
    from(table: string) {
      if (table === 'accounts') {
        const chain: Record<string, unknown> & { _updatePayload?: Record<string, unknown> } = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: () => Promise.resolve({ data: h.state.account, error: null }),
          update: (payload: Record<string, unknown>) => {
            chain._updatePayload = payload
            h.state.updatedRows.push(payload)
            return chain
          },
          single: () => Promise.resolve({ data: h.state.updateResult, error: null }),
        }
        return chain
      }
      if (table === 'profiles') {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => Promise.resolve({ data: h.state.members, error: null }),
        }
        return chain
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

vi.mock('@/lib/auth/admin-client', () => ({ supabaseAdmin: () => fakeDb() }))

import { GET, PATCH } from './route'

const params = (id = 'acct-1') => ({ params: Promise.resolve({ id }) })

function patchRequest(body: Record<string, unknown>) {
  return new Request('https://x.test/api/superadmin/accounts/acct-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  h.requirePlatformAdmin.mockReset()
  h.requirePlatformAdmin.mockResolvedValue({ userId: 'admin-1' })
  h.recordPlatformAdminAction.mockReset()
  h.state.account = {
    id: 'acct-1',
    name: 'Acme',
    owner_user_id: 'owner-1',
    created_at: '2026-01-01T00:00:00.000Z',
    suspended_at: null,
    deleted_at: null,
    mfa_required: false,
  }
  h.state.members = [
    { user_id: 'owner-1', full_name: 'Owner', email: 'owner@example.com', account_role: 'owner' },
  ]
  h.state.updatedRows = []
  h.state.updateResult = { id: 'acct-1', name: 'Acme', suspended_at: null, deleted_at: null }
})

describe('GET /api/superadmin/accounts/[id]', () => {
  it('returns 404 when the account does not exist', async () => {
    h.state.account = null
    const res = await GET(new Request('https://x.test'), params())
    expect(res.status).toBe(404)
  })

  it('returns the account detail with its members', async () => {
    const res = await GET(new Request('https://x.test'), params())
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.account).toMatchObject({ id: 'acct-1', name: 'Acme', mfaRequired: false })
    expect(body.members).toEqual([
      { userId: 'owner-1', fullName: 'Owner', email: 'owner@example.com', role: 'owner' },
    ])
  })
})

describe('PATCH /api/superadmin/accounts/[id]', () => {
  it('suspends the account and records the action', async () => {
    h.state.updateResult = { id: 'acct-1', name: 'Acme', suspended_at: '2026-01-02T00:00:00.000Z', deleted_at: null }
    const res = await PATCH(patchRequest({ suspended: true }), params())
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ suspended_at: expect.any(String) })
    expect(h.recordPlatformAdminAction).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: 'admin-1', targetAccountId: 'acct-1' }),
    )
  })

  it('restores a suspended account when suspended: false', async () => {
    const res = await PATCH(patchRequest({ suspended: false }), params())
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ suspended_at: null })
  })

  it('soft-deletes the account when deleted: true', async () => {
    const res = await PATCH(patchRequest({ deleted: true }), params())
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ deleted_at: expect.any(String) })
  })

  it('edits the name', async () => {
    const res = await PATCH(patchRequest({ name: 'New Name' }), params())
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ name: 'New Name' })
  })

  it('edits the monthly fee (RQ2026-1003 Fase C)', async () => {
    const res = await PATCH(patchRequest({ monthly_fee_pen: 120 }), params())
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ monthly_fee_pen: 120 })
  })

  it('rejects a non-positive monthly fee', async () => {
    const res = await PATCH(patchRequest({ monthly_fee_pen: 0 }), params())
    expect(res.status).toBe(400)
    expect(h.state.updatedRows).toHaveLength(0)
  })

  it('returns 400 when the body has no recognized field', async () => {
    const res = await PATCH(patchRequest({}), params())
    expect(res.status).toBe(400)
    expect(h.state.updatedRows).toHaveLength(0)
  })

  it('sets require_mfa on the account (RQ2026-1003 Fase E)', async () => {
    const res = await PATCH(patchRequest({ require_mfa: true }), params())
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ mfa_required: true })
  })

  it('clears require_mfa when set to false', async () => {
    const res = await PATCH(patchRequest({ require_mfa: false }), params())
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ mfa_required: false })
  })

  it('returns 403 for a non-platform-admin without touching the database', async () => {
    const { ForbiddenError } = await import('@/lib/auth/account')
    h.requirePlatformAdmin.mockRejectedValue(new ForbiddenError())
    const res = await PATCH(patchRequest({ suspended: true }), params())
    expect(res.status).toBe(403)
    expect(h.state.updatedRows).toHaveLength(0)
  })
})
