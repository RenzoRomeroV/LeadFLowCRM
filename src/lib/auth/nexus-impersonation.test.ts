import { describe, expect, it, vi } from 'vitest'
import { redeemNexusToken } from './nexus-impersonation'

const BASE = 'http://legacy:10000'
const TOKEN = 'Zx9_fakeTokenForTests-0123456789abcdefABCDE'
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function legacy(opts: { impersonate?: Response; me?: Response } = {}) {
  const calls: { url: string; init?: RequestInit }[] = []
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url)
    calls.push({ url: u, init })
    if (u.endsWith('/api/v1/comercial/auth/impersonate'))
      return opts.impersonate ?? json(200, { access_token: 'acc', refresh_token: 'ref', token_type: 'bearer' })
    if (u.endsWith('/api/v1/comercial/auth/me'))
      return opts.me ?? json(200, { id: 'u-1', email: 'Gabo@Example.com', status: 'active', role: 'user' })
    if (u.endsWith('/api/v1/comercial/auth/logout')) return new Response(null, { status: 204 })
    return json(404, {})
  })
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls }
}

describe('redeemNexusToken', () => {
  it('redeems the one-time Nexus token with LeadFlow and returns who it is for', async () => {
    const { fetchImpl, calls } = legacy()
    const out = await redeemNexusToken(TOKEN, { legacyBase: BASE, fetchImpl })
    expect(out).toEqual({ ok: true, userId: 'u-1', email: 'gabo@example.com' })
    expect(calls[0]).toMatchObject({ url: `${BASE}/api/v1/comercial/auth/impersonate` })
    expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({ token: TOKEN })
    expect(new Headers(calls[1]!.init!.headers).get('authorization')).toBe('Bearer acc')
    // The legacy session it opened is closed right away.
    expect(calls.some((c) => c.url.endsWith('/logout'))).toBe(true)
  })

  it('rejects an invalid, used or expired token', async () => {
    const { fetchImpl } = legacy({ impersonate: json(401, { detail: 'Token de impersonación inválido' }) })
    expect(await redeemNexusToken(TOKEN, { legacyBase: BASE, fetchImpl })).toEqual({ ok: false, reason: 'invalid_token' })
  })

  it('rejects an inactive user', async () => {
    const { fetchImpl } = legacy({ me: json(200, { id: 'u-1', email: 'a@b.c', status: 'disabled', role: 'user' }) })
    expect(await redeemNexusToken(TOKEN, { legacyBase: BASE, fetchImpl })).toEqual({ ok: false, reason: 'invalid_token' })
  })

  it('never calls LeadFlow without a plausible token or when not configured', async () => {
    const { fetchImpl } = legacy()
    expect(await redeemNexusToken('', { legacyBase: BASE, fetchImpl })).toEqual({ ok: false, reason: 'invalid_token' })
    expect(await redeemNexusToken('x'.repeat(600), { legacyBase: BASE, fetchImpl })).toEqual({ ok: false, reason: 'invalid_token' })
    expect(await redeemNexusToken(TOKEN, { legacyBase: '', fetchImpl })).toEqual({ ok: false, reason: 'not_configured' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('reports LeadFlow being down as unavailable', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED')
    }) as unknown as typeof fetch
    expect(await redeemNexusToken(TOKEN, { legacyBase: BASE, fetchImpl })).toEqual({ ok: false, reason: 'unavailable' })
  })
})
