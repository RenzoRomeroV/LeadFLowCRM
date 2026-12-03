import { describe, expect, it } from 'vitest'
import { buildRanking, channelOf, periodRange, type RankAttribution } from './ranking'

const NOW = new Date('2026-12-03T12:00:00Z')

function row(p: Partial<RankAttribution> & { contact_id: string; ad_id: string }): RankAttribution {
  return { headline: null, captured_at: '2026-12-01T10:00:00Z', media_type: 'organic_facebook', source_url: null, ...p }
}

describe('channelOf', () => {
  it('tells organic Facebook, organic Instagram and an unknown organic post apart', () => {
    expect(channelOf({ media_type: 'organic_facebook', source_url: null })).toBe('facebook')
    expect(channelOf({ media_type: 'organic_instagram', source_url: null })).toBe('instagram')
    expect(channelOf({ media_type: 'organic_post', source_url: null })).toBe('organic')
  })

  it('files a Click-to-WhatsApp ad under the network of its link', () => {
    expect(channelOf({ media_type: 'image', source_url: 'https://www.instagram.com/p/abc' })).toBe('instagram_ad')
    expect(channelOf({ media_type: 'video', source_url: 'https://fb.me/xyz' })).toBe('facebook_ad')
    expect(channelOf({ media_type: null, source_url: null })).toBe('facebook_ad')
  })
})

describe('buildRanking', () => {
  const attributions = [
    row({ contact_id: 'c1', ad_id: 'post:PAAAA2', headline: 'Publicación: Contixa', captured_at: '2026-11-10T10:00:00Z' }),
    row({ contact_id: 'c2', ad_id: 'post:PAAAA2', headline: 'Publicación: Contixa', media_type: 'organic_instagram', captured_at: '2026-11-20T10:00:00Z' }),
    row({ contact_id: 'c3', ad_id: 'post:PAAAA2', media_type: 'image', source_url: 'https://fb.me/x', captured_at: '2026-12-02T10:00:00Z' }),
    row({ contact_id: 'c4', ad_id: 'post:PBBBB3', headline: 'Publicación: LeadFlow', captured_at: '2026-12-01T09:00:00Z' }),
    row({ contact_id: 'c5', ad_id: 'post:PBBBB3', headline: 'Publicación: LeadFlow', captured_at: '2026-12-01T11:00:00Z' }),
  ]
  const deals = [
    { contact_id: 'c4', status: 'won' as const, updated_at: '2026-12-02T00:00:00Z' },
    { contact_id: 'c1', status: 'open' as const, updated_at: '2026-12-02T00:00:00Z' },
  ]
  const spend = [{ ad_id: 'post:PAAAA2', label: 'Publicación: Contixa', amount: 30 }]

  it('ranks by sales first, then by leads', () => {
    const { items } = buildRanking(attributions, deals, spend, { now: NOW })
    expect(items.map((i) => [i.rank, i.adId])).toEqual([
      [1, 'post:PBBBB3'],
      [2, 'post:PAAAA2'],
    ])
  })

  it('says which networks each post brought leads from, and when', () => {
    const { items } = buildRanking(attributions, deals, spend, { now: NOW })
    const contixa = items.find((i) => i.adId === 'post:PAAAA2')!
    expect(contixa.leadsCount).toBe(3)
    expect(contixa.channels).toEqual({ facebook: 1, instagram: 1, facebook_ad: 1 })
    expect(contixa.firstLeadAt).toBe('2026-11-10T10:00:00Z')
    expect(contixa.lastLeadAt).toBe('2026-12-02T10:00:00Z')
    expect(contixa.spend).toBe(30)
  })

  it('totals leads and sales per network', () => {
    const { byChannel } = buildRanking(attributions, deals, spend, { now: NOW })
    expect(byChannel).toEqual(
      expect.arrayContaining([
        { channel: 'facebook', leads: 3, won: 1 },
        { channel: 'instagram', leads: 1, won: 0 },
        { channel: 'facebook_ad', leads: 1, won: 0 },
      ]),
    )
    expect(byChannel.map((c) => c.channel)).not.toContain('instagram_ad')
  })

  it('counts only the leads that arrived in the chosen dates', () => {
    const { items, byChannel } = buildRanking(attributions, deals, spend, {
      now: NOW,
      from: new Date('2026-12-01T00:00:00Z'),
      to: new Date('2026-12-31T23:59:59Z'),
    })
    const contixa = items.find((i) => i.adId === 'post:PAAAA2')!
    expect(contixa.leadsCount).toBe(1)
    expect(contixa.channels).toEqual({ facebook_ad: 1 })
    expect(byChannel.find((c) => c.channel === 'instagram')).toBeUndefined()
  })

  it('is empty without data', () => {
    expect(buildRanking([], [], [], { now: NOW })).toEqual({ items: [], byChannel: [] })
  })
})

describe('periodRange (Lima days)', () => {
  // 2026-12-03 02:00 UTC is still 2026-12-02 in Lima.
  const now = new Date('2026-12-03T02:00:00Z')
  it('this month, last month, last 90 days and everything', () => {
    expect(periodRange('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-02' })
    expect(periodRange('lastMonth', now)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(periodRange('days90', now)).toEqual({ from: '2026-09-04', to: '2026-12-02' })
    expect(periodRange('all', now)).toEqual({})
  })

  it('handles January (last month is December of the year before)', () => {
    expect(periodRange('lastMonth', new Date('2027-01-15T12:00:00Z'))).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })
})
