import { beforeEach, describe, expect, it, vi } from 'vitest'

const MEMBER_UUID = '11111111-1111-1111-1111-111111111111'
const OTHER_MEMBER_UUID = '22222222-2222-2222-2222-222222222222'
const NON_MEMBER_UUID = '99999999-9999-9999-9999-999999999999'

const h = vi.hoisted(() => ({
  ctx: {
    supabase: null as unknown,
    userId: 'user-1',
    accountId: 'acct-1',
    role: 'admin' as string,
    account: { id: 'acct-1', name: 'Acme', leadsWebUserId: null as string | null },
  },
  state: {
    members: ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222'] as string[],
    updatedRows: [] as Record<string, unknown>[],
    updateResult: { id: 'acct-1', name: 'Acme', leads_web_user_id: null as string | null },
  },
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => h.ctx),
  getCurrentAccount: vi.fn(async () => h.ctx),
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))

vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})

function fakeSupabase() {
  return {
    from(table: string) {
      if (table === 'profiles') {
        let targetUserId: string | undefined
        const chain = {
          select: () => chain,
          eq: (col: string, val: string) => {
            if (col === 'user_id') targetUserId = val
            return chain
          },
          maybeSingle: () =>
            Promise.resolve({
              data: targetUserId && h.state.members.includes(targetUserId) ? { user_id: targetUserId } : null,
              error: null,
            }),
        }
        return chain
      }
      if (table === 'accounts') {
        const chain: Record<string, unknown> = {
          update: (payload: Record<string, unknown>) => {
            h.state.updatedRows.push(payload)
            return chain
          },
          eq: () => chain,
          select: () => chain,
          single: () => Promise.resolve({ data: h.state.updateResult, error: null }),
        }
        return chain
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

import { GET, PATCH } from './route'

function patchRequest(body: Record<string, unknown>) {
  return new Request('https://x.test/api/account', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  h.ctx.supabase = fakeSupabase()
  h.ctx.account = { id: 'acct-1', name: 'Acme', leadsWebUserId: null }
  h.state.members = [MEMBER_UUID, OTHER_MEMBER_UUID]
  h.state.updatedRows = []
  h.state.updateResult = { id: 'acct-1', name: 'Acme', leads_web_user_id: null }
})

describe('GET /api/account', () => {
  it('returns leadsWebUserId in the account object', async () => {
    h.ctx.account = { id: 'acct-1', name: 'Acme', leadsWebUserId: OTHER_MEMBER_UUID }
    const res = await GET()
    const body = await res.json()
    expect(body.account.leadsWebUserId).toBe(OTHER_MEMBER_UUID)
  })
})

describe('PATCH /api/account — leads_web_user_id', () => {
  it('sets leads_web_user_id when the target is a member of the same account', async () => {
    h.state.updateResult = { id: 'acct-1', name: 'Acme', leads_web_user_id: OTHER_MEMBER_UUID }
    const res = await PATCH(patchRequest({ leads_web_user_id: OTHER_MEMBER_UUID }))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ leads_web_user_id: OTHER_MEMBER_UUID })
    expect(body.account.leadsWebUserId).toBe(OTHER_MEMBER_UUID)
  })

  it('clears leads_web_user_id when set to null', async () => {
    const res = await PATCH(patchRequest({ leads_web_user_id: null }))
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toMatchObject({ leads_web_user_id: null })
  })

  it('rejects a leads_web_user_id that is not a member of the account', async () => {
    const res = await PATCH(patchRequest({ leads_web_user_id: NON_MEMBER_UUID }))
    expect(res.status).toBe(400)
    expect(h.state.updatedRows).toHaveLength(0)
  })

  it('rejects a malformed leads_web_user_id', async () => {
    const res = await PATCH(patchRequest({ leads_web_user_id: 'not-a-uuid' }))
    expect(res.status).toBe(400)
    expect(h.state.updatedRows).toHaveLength(0)
  })

  it('still supports renaming the account alone (existing behavior)', async () => {
    h.state.updateResult = { id: 'acct-1', name: 'New name', leads_web_user_id: null }
    const res = await PATCH(patchRequest({ name: 'New name' }))
    expect(res.status).toBe(200)
    expect(h.state.updatedRows[0]).toEqual({ name: 'New name' })
  })

  it('rejects a body with neither name nor leads_web_user_id', async () => {
    const res = await PATCH(patchRequest({}))
    expect(res.status).toBe(400)
  })

  it('returns 400, not 500, for a non-object JSON body (found in review)', async () => {
    const res = await PATCH(
      new Request('https://x.test/api/account', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify('just a string'),
      }),
    )
    expect(res.status).toBe(400)
  })
})
