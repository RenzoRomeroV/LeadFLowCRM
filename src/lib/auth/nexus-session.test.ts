import { describe, expect, it, vi } from 'vitest'
import { startNexusSession, type NexusSessionDeps } from './nexus-session'

function deps(over: Partial<NexusSessionDeps> = {}): NexusSessionDeps {
  return {
    redeem: vi.fn(async () => ({ ok: true as const, userId: 'u-1', email: 'gabo@example.com' })),
    getUser: vi.fn(async () => ({ id: 'u-1', email: 'Gabo@Example.com' })),
    magicLinkHash: vi.fn(async () => 'hashed-123'),
    verifyHash: vi.fn(async () => true),
    audit: vi.fn(),
    ...over,
  }
}

describe('startNexusSession', () => {
  it('opens a session as the CRM user the Nexus token was issued for', async () => {
    const d = deps()
    expect(await startNexusSession('tok', d)).toEqual({ status: 200, body: { ok: true } })
    expect(d.getUser).toHaveBeenCalledWith('u-1')
    expect(d.magicLinkHash).toHaveBeenCalledWith('Gabo@Example.com')
    expect(d.verifyHash).toHaveBeenCalledWith('hashed-123')
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-1', outcome: 'ok' }))
  })

  it('refuses an invalid token without touching the CRM', async () => {
    const d = deps({ redeem: vi.fn(async () => ({ ok: false as const, reason: 'invalid_token' as const })) })
    expect(await startNexusSession('tok', d)).toEqual({ status: 401, body: { error: 'invalid_token' } })
    expect(d.getUser).not.toHaveBeenCalled()
    expect(d.magicLinkHash).not.toHaveBeenCalled()
  })

  it('reports LeadFlow down / not configured as 503', async () => {
    const d = deps({ redeem: vi.fn(async () => ({ ok: false as const, reason: 'unavailable' as const })) })
    expect((await startNexusSession('tok', d)).status).toBe(503)
  })

  it('refuses when the user is not in the CRM or the email does not match', async () => {
    expect(await startNexusSession('tok', deps({ getUser: vi.fn(async () => null) }))).toEqual({
      status: 404,
      body: { error: 'user_not_found' },
    })
    const d = deps({ getUser: vi.fn(async () => ({ id: 'u-1', email: 'otro@example.com' })) })
    expect(await startNexusSession('tok', d)).toEqual({ status: 403, body: { error: 'user_mismatch' } })
    expect(d.magicLinkHash).not.toHaveBeenCalled()
  })

  it('fails closed when the session cannot be opened', async () => {
    expect((await startNexusSession('tok', deps({ magicLinkHash: vi.fn(async () => null) }))).status).toBe(500)
    expect((await startNexusSession('tok', deps({ verifyHash: vi.fn(async () => false) }))).status).toBe(500)
  })
})
