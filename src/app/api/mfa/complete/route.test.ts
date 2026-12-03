import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  state: {
    user: { id: 'user-1' } as { id: string } | null,
    challengeError: null as { message: string } | null,
    verifyError: null as { message: string } | null,
    inserted: [] as Record<string, unknown>[],
  },
  setCookieCalls: [] as { name: string; value: string; options: Record<string, unknown> }[],
}))

function fakeSupabase() {
  return {
    auth: {
      getUser: () => Promise.resolve({ data: { user: h.state.user }, error: null }),
      mfa: {
        challenge: () =>
          h.state.challengeError
            ? Promise.resolve({ data: null, error: h.state.challengeError })
            : Promise.resolve({ data: { id: 'challenge-1' }, error: null }),
        verify: () =>
          h.state.verifyError
            ? Promise.resolve({ data: null, error: h.state.verifyError })
            : Promise.resolve({ data: { access_token: 'tok' }, error: null }),
      },
    },
    from(table: string) {
      if (table === 'mfa_recovery_codes') {
        return {
          insert: (rows: Record<string, unknown>[]) => {
            h.state.inserted.push(...rows)
            return Promise.resolve({ error: null })
          },
        }
      }
      throw new Error(`unexpected table: ${table}`)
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
  h.state.challengeError = null
  h.state.verifyError = null
  h.state.inserted = []
})

describe('POST /api/mfa/complete', () => {
  it('returns 401 with no session', async () => {
    h.state.user = null
    const res = await POST(req({ factorId: 'f1', code: '123456' }))
    expect(res.status).toBe(401)
  })

  it('returns 400 when the TOTP code is rejected', async () => {
    h.state.verifyError = { message: 'Invalid TOTP code' }
    const res = await POST(req({ factorId: 'f1', code: '000000' }))
    expect(res.status).toBe(400)
  })

  it('on success without isEnrollment, sets the mfa cookie and returns no recovery codes', async () => {
    const res = await POST(req({ factorId: 'f1', code: '123456' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.recoveryCodes).toBeNull()
    expect(res.headers.get('set-cookie')).toContain('wacrm_mfa_ok=')
    expect(h.state.inserted).toHaveLength(0)
  })

  it('on success with isEnrollment, generates and stores 10 hashed recovery codes', async () => {
    const res = await POST(req({ factorId: 'f1', code: '123456', isEnrollment: true }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.recoveryCodes).toHaveLength(10)
    expect(new Set(body.recoveryCodes).size).toBe(10)
    expect(h.state.inserted).toHaveLength(10)
    for (const row of h.state.inserted) {
      expect(row.user_id).toBe('user-1')
      expect(typeof row.code_hash).toBe('string')
      expect(row.code_hash).not.toBe(body.recoveryCodes[0])
    }
  })
})
