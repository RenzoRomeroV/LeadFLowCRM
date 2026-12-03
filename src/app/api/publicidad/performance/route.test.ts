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
  return {
    from(table: string) {
      if (table === 'ad_attributions') {
        return { select: () => ({ eq: () => Promise.resolve({ data: h.state.attributions, error: null }) }) }
      }
      if (table === 'deals') {
        return { select: () => ({ eq: () => Promise.resolve({ data: h.state.deals, error: null }) }) }
      }
      if (table === 'ad_spend') {
        return { select: () => ({ eq: () => Promise.resolve({ data: h.state.spend, error: null }) }) }
      }
      throw new Error(`unexpected table: ${table}`)
    },
  }
}

import { GET } from './route'

beforeEach(() => {
  h.requireRole.mockReset()
  h.requireRole.mockResolvedValue({ supabase: fakeSupabase(), accountId: 'acct-1', userId: 'user-1' })
  h.state.attributions = []
  h.state.deals = []
  h.state.spend = []
})

describe('GET /api/publicidad/performance', () => {
  it('returns 403 when the role check throws', async () => {
    class ForbiddenLike extends Error {
      status = 403
    }
    h.requireRole.mockRejectedValue(new ForbiddenLike('Insufficient role'))
    const res = await GET()
    expect(res.status).toBe(403)
  })

  it('returns an empty list when there is no attribution or spend yet', async () => {
    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toEqual({ ads: [] })
  })

  it('aggregates attributions, deals, and spend into a sorted performance list', async () => {
    h.state.attributions = [
      { contact_id: 'c1', ad_id: 'ad-1', headline: 'Promo A', captured_at: '2026-11-01T00:00:00.000Z' },
      { contact_id: 'c2', ad_id: 'ad-2', headline: 'Promo B', captured_at: '2026-11-02T00:00:00.000Z' },
      { contact_id: 'c3', ad_id: 'ad-2', headline: 'Promo B', captured_at: '2026-11-03T00:00:00.000Z' },
    ]
    h.state.deals = [{ contact_id: 'c1', status: 'won', updated_at: '2026-11-05T00:00:00.000Z' }]
    h.state.spend = [{ ad_id: 'ad-1', label: null, amount: 50 }]

    const res = await GET()
    const body = await res.json()
    expect(res.status).toBe(200)
    // ad-2 has 2 leads vs ad-1's 1 — sorted leadsCount descending.
    expect(body.ads.map((a: { adId: string }) => a.adId)).toEqual(['ad-2', 'ad-1'])
    const ad1 = body.ads.find((a: { adId: string }) => a.adId === 'ad-1')
    expect(ad1).toMatchObject({ leadsCount: 1, wonCount: 1, spend: 50, cpaPerLead: 50, cpaPerSale: 50 })
  })

  // Captador de Clientes records its outreach in ad_attributions so the
  // chatbot knows the context — but that is not advertising.
  it('leaves prospecting outreach out of ad performance', async () => {
    h.state.attributions = [
      { contact_id: 'c1', ad_id: 'ad-1', headline: 'Promo A', captured_at: '2026-11-01T00:00:00.000Z', media_type: null },
      { contact_id: 'c2', ad_id: 'prospect:camp-1', headline: 'Prospección: web', captured_at: '2026-11-02T00:00:00.000Z', media_type: 'prospecting' },
    ]
    const body = await (await GET()).json()
    expect(body.ads.map((a: { adId: string }) => a.adId)).toEqual(['ad-1'])
  })
})
