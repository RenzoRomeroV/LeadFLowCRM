import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ verifyOtp: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { verifyOtp: h.verifyOtp } }),
}))

import { POST } from './route'

const call = (body: unknown) =>
  POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }))

beforeEach(() => h.verifyOtp.mockReset().mockResolvedValue({ error: null }))

describe('POST /api/auth/link-session', () => {
  it('opens the session of a one-time login link', async () => {
    const res = await call({ token_hash: 'abc123def456' })
    expect(res.status).toBe(200)
    expect(h.verifyOtp).toHaveBeenCalledWith({ type: 'email', token_hash: 'abc123def456' })
  })

  it('refuses a used/expired link', async () => {
    h.verifyOtp.mockResolvedValue({ error: { message: 'expired' } })
    expect((await call({ token_hash: 'abc123def456' })).status).toBe(401)
  })

  it('refuses a missing or malformed hash without calling Supabase', async () => {
    expect((await call({})).status).toBe(400)
    expect((await call({ token_hash: 'x'.repeat(600) })).status).toBe(400)
    expect(h.verifyOtp).not.toHaveBeenCalled()
  })
})
