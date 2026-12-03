import { afterEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  sessionUser: { id: 'user-1' } as { id: string } | null,
  sessionErr: null as unknown,
  isAdminRow: null as { user_id: string } | null,
  inserted: [] as Record<string, unknown>[],
  insertErr: null as unknown,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: () => Promise.resolve({ data: { user: h.sessionUser }, error: h.sessionErr }),
    },
  }),
}))

vi.mock('./admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'platform_admins') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: h.isAdminRow, error: null }),
            }),
          }),
        }
      }
      if (table === 'platform_admin_actions') {
        return {
          insert: (row: Record<string, unknown>) => {
            h.inserted.push(row)
            return Promise.resolve({ error: h.insertErr })
          },
        }
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }),
}))

const { requirePlatformAdmin, recordPlatformAdminAction, getIsPlatformAdmin } = await import(
  './platform-admin'
)
const { UnauthorizedError, ForbiddenError } = await import('./account')

afterEach(() => {
  h.sessionUser = { id: 'user-1' }
  h.sessionErr = null
  h.isAdminRow = null
  h.inserted = []
  h.insertErr = null
})

describe('requirePlatformAdmin', () => {
  it('throws UnauthorizedError when there is no session', async () => {
    h.sessionUser = null
    await expect(requirePlatformAdmin()).rejects.toBeInstanceOf(UnauthorizedError)
  })

  it('throws ForbiddenError when the session user is not in platform_admins', async () => {
    h.isAdminRow = null
    await expect(requirePlatformAdmin()).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('resolves { userId } when the session user is in platform_admins', async () => {
    h.isAdminRow = { user_id: 'user-1' }
    await expect(requirePlatformAdmin()).resolves.toEqual({ userId: 'user-1' })
  })
})

describe('getIsPlatformAdmin', () => {
  it('is true when the session user is in platform_admins', async () => {
    h.isAdminRow = { user_id: 'user-1' }
    await expect(getIsPlatformAdmin()).resolves.toBe(true)
  })

  it('is false (never throws) when the user is not in platform_admins', async () => {
    h.isAdminRow = null
    await expect(getIsPlatformAdmin()).resolves.toBe(false)
  })

  it('is false (never throws) when there is no session or auth errors', async () => {
    h.sessionUser = null
    await expect(getIsPlatformAdmin()).resolves.toBe(false)
    h.sessionUser = { id: 'user-1' }
    h.sessionErr = new Error('auth down')
    await expect(getIsPlatformAdmin()).resolves.toBe(false)
  })
})

describe('recordPlatformAdminAction', () => {
  it('inserts a row with actor/action/target/detail', async () => {
    await recordPlatformAdminAction({
      actorUserId: 'user-1',
      action: 'suspend_account',
      targetAccountId: 'acct-1',
      detail: { reason: 'test' },
    })
    expect(h.inserted[0]).toMatchObject({
      actor_user_id: 'user-1',
      action: 'suspend_account',
      target_account_id: 'acct-1',
      detail: { reason: 'test' },
    })
  })

  it('swallows a DB error instead of throwing', async () => {
    h.insertErr = { message: 'db down' }
    await expect(
      recordPlatformAdminAction({ actorUserId: 'user-1', action: 'x' }),
    ).resolves.toBeUndefined()
  })
})
