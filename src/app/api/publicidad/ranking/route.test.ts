import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  requireRole: vi.fn(),
  state: {
    attributions: [] as Record<string, unknown>[],
    deals: [] as Record<string, unknown>[],
    spend: [] as Record<string, unknown>[],
  },
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: h.requireRole,
  toErrorResponse: vi.fn((err: { status?: number; message?: string }) =>
    Response.json({ error: err?.message ?? 'auth' }, { status: err?.status ?? 403 }),
  ),
}))

function fakeSupabase() {
  const rows: Record<string, () => Record<string, unknown>[]> = {
    ad_attributions: () => h.state.attributions,
    deals: () => h.state.deals,
    ad_spend: () => h.state.spend,
  }
  return {
    from(table: string) {
      const get = rows[table]
      if (!get) throw new Error(`unexpected table: ${table}`)
      return { select: () => ({ eq: () => Promise.resolve({ data: get(), error: null }) }) }
    },
  }
}

import { GET } from './route'

const url = (q = '') => new Request(`https://x.test/api/publicidad/ranking${q}`)

beforeEach(() => {
  h.requireRole.mockReset()
  h.requireRole.mockResolvedValue({ supabase: fakeSupabase(), accountId: 'acct-1', userId: 'user-1' })
  h.state.attributions = [
    { contact_id: 'c1', ad_id: 'post:PAAAA2', headline: 'Publicación: Contixa', captured_at: '2026-11-10T10:00:00Z', media_type: 'organic_facebook', source_url: null },
    { contact_id: 'c2', ad_id: 'post:PBBBB3', headline: 'Publicación: LeadFlow', captured_at: '2026-12-02T10:00:00Z', media_type: 'organic_instagram', source_url: null },
    { contact_id: 'c3', ad_id: 'prospect:1', headline: 'Captador', captured_at: '2026-12-02T10:00:00Z', media_type: 'prospecting', source_url: null },
  ]
  h.state.deals = [{ contact_id: 'c2', status: 'won', updated_at: '2026-12-02T12:00:00Z' }]
  h.state.spend = []
})

describe('GET /api/publicidad/ranking', () => {
  it('returns 403 when the role check throws', async () => {
    class ForbiddenLike extends Error {
      status = 403
    }
    h.requireRole.mockRejectedValue(new ForbiddenLike('Insufficient role'))
    expect((await GET(url())).status).toBe(403)
  })

  it('ranks posts by sales and leaves Captador de Clientes outreach out', async () => {
    const body = await (await GET(url())).json()
    expect(body.items.map((i: { adId: string }) => i.adId)).toEqual(['post:PBBBB3', 'post:PAAAA2'])
    expect(body.byChannel).toEqual(
      expect.arrayContaining([
        { channel: 'instagram', leads: 1, won: 1 },
        { channel: 'facebook', leads: 1, won: 0 },
      ]),
    )
  })

  it('filters by the chosen dates (whole days, Lima time)', async () => {
    const body = await (await GET(url('?from=2026-12-01&to=2026-12-31'))).json()
    expect(body.items.map((i: { adId: string }) => i.adId)).toEqual(['post:PBBBB3'])
  })

  it('rejects a malformed date', async () => {
    expect((await GET(url('?from=ayer'))).status).toBe(400)
  })
})
