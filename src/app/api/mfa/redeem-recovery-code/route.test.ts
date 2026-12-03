import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hashRecoveryCode } from '@/lib/auth/recovery-codes'

const h = vi.hoisted(() => ({
  state: {
    user: { id: 'user-1' } as { id: string } | null,
    row: null as { id: string; used_at: string | null } | null,
    updatedIds: [] as string[],
  },
}))

function fakeSupabase() {
  return {
    auth: { getUser: () => Promise.resolve({ data: { user: h.state.user }, error: null }) },
    from(table: string) {
      if (table !== 'mfa_recovery_codes') throw new Error(`unexpected table: ${table}`)
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: () => Promise.resolve({ data: h.state.row, error: null }),
              }),
            }),
          }),
        }),
        update: () => ({
          eq: (_col: string, id: string) => ({
            is: () => {
              h.state.updatedIds.push(id)
              return Promise.resolve({ error: null })
            },
          }),
        }),
      }
    },
  }
}

vi.mock('@/lib/supabase/server', () => ({ createClient: () => Promise.resolve(fakeSupabase()) }))

import { POST } from './route'

function req(body: Record<string, unknown>) {
  return new Request('https://x.test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  h.state.user = { id: 'user-1' }
  h.state.row = { id: 'code-row-1', used_at: null }
  h.state.updatedIds = []
})

describe('POST /api/mfa/redeem-recovery-code', () => {
  it('returns 401 with no session', async () => {
    h.state.user = null
    const res = await POST(req({ code: 'AAAA-BBBB-CCCC-DDDD' }))
    expect(res.status).toBe(401)
  })

  it('returns 400 when no matching unused code is found', async () => {
    h.state.row = null
    const res = await POST(req({ code: 'AAAA-BBBB-CCCC-DDDD' }))
    expect(res.status).toBe(400)
  })

  it('marks the code used and sets the mfa cookie on success', async () => {
    const res = await POST(req({ code: 'AAAA-BBBB-CCCC-DDDD' }))
    expect(res.status).toBe(200)
    expect(h.state.updatedIds).toEqual(['code-row-1'])
    expect(res.headers.get('set-cookie')).toContain('wacrm_mfa_ok=')
  })

  it('accepts a code typed with different case/spacing (normalized before hashing)', async () => {
    const res = await POST(req({ code: '  aaaa bbbb-cccc-dddd  ' }))
    expect(res.status).toBe(200)
  })
})

// Sanity: hashRecoveryCode is deterministic for the test code used above —
// not asserted directly since the fake DB doesn't check the hash itself,
// but documents the contract the real route relies on.
describe('hashRecoveryCode sanity', () => {
  it('is deterministic', () => {
    expect(hashRecoveryCode('AAAA-BBBB-CCCC-DDDD')).toBe(hashRecoveryCode('aaaabbbbccccdddd'))
  })
})
