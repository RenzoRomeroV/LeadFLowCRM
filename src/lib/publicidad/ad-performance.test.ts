import { describe, expect, it } from 'vitest'
import { buildAdPerformance, INTERESTED_WINDOW_DAYS } from './ad-performance'

const NOW = new Date('2026-11-25T00:00:00.000Z')

describe('buildAdPerformance', () => {
  it('counts a contact who clicked the same ad twice as one lead, not two', () => {
    const result = buildAdPerformance(
      [
        { contact_id: 'c1', ad_id: 'ad-1', headline: 'Promo', captured_at: '2026-11-01T00:00:00.000Z' },
        { contact_id: 'c1', ad_id: 'ad-1', headline: 'Promo', captured_at: '2026-11-10T00:00:00.000Z' },
      ],
      [],
      [],
      NOW,
    )
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({ adId: 'ad-1', leadsCount: 1 })
  })

  it('counts two different contacts clicking the same ad as two leads', () => {
    const result = buildAdPerformance(
      [
        { contact_id: 'c1', ad_id: 'ad-1', headline: null, captured_at: '2026-11-01T00:00:00.000Z' },
        { contact_id: 'c2', ad_id: 'ad-1', headline: null, captured_at: '2026-11-02T00:00:00.000Z' },
      ],
      [],
      [],
      NOW,
    )
    expect(result[0]).toMatchObject({ adId: 'ad-1', leadsCount: 2 })
  })

  it('attributes a contact\'s deals to their MOST RECENT ad click, not an earlier one', () => {
    const result = buildAdPerformance(
      [
        { contact_id: 'c1', ad_id: 'ad-A', headline: 'A', captured_at: '2026-10-01T00:00:00.000Z' },
        { contact_id: 'c1', ad_id: 'ad-B', headline: 'B', captured_at: '2026-11-20T00:00:00.000Z' },
      ],
      [{ contact_id: 'c1', status: 'won', updated_at: '2026-11-22T00:00:00.000Z' }],
      [],
      NOW,
    )
    const adA = result.find((r) => r.adId === 'ad-A')!
    const adB = result.find((r) => r.adId === 'ad-B')!
    expect(adA.wonCount).toBe(0)
    expect(adB.wonCount).toBe(1)
  })

  it('splits open deals into interested (recent) vs stale, never both', () => {
    const result = buildAdPerformance(
      [{ contact_id: 'c1', ad_id: 'ad-1', headline: null, captured_at: '2026-11-01T00:00:00.000Z' }],
      [
        { contact_id: 'c1', status: 'open', updated_at: '2026-11-20T00:00:00.000Z' }, // 5 days ago
        { contact_id: 'c1', status: 'open', updated_at: '2026-10-01T00:00:00.000Z' }, // >14 days ago
      ],
      [],
      NOW,
    )
    expect(result[0]).toMatchObject({ interestedCount: 1, staleCount: 1 })
  })

  it('respects the configured interested window exactly', () => {
    expect(INTERESTED_WINDOW_DAYS).toBe(14)
  })

  it('keeps an ad with spend but zero attributions visible, with a null CPA (never a fabricated number)', () => {
    const result = buildAdPerformance([], [], [{ ad_id: 'ad-1', label: 'Campaña X', amount: 150 }], NOW)
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      adId: 'ad-1',
      label: 'Campaña X',
      leadsCount: 0,
      spend: 150,
      cpaPerLead: null,
      cpaPerSale: null,
    })
  })

  it('computes cpaPerLead and cpaPerSale when the denominators are non-zero', () => {
    const result = buildAdPerformance(
      [
        { contact_id: 'c1', ad_id: 'ad-1', headline: null, captured_at: '2026-11-01T00:00:00.000Z' },
        { contact_id: 'c2', ad_id: 'ad-1', headline: null, captured_at: '2026-11-02T00:00:00.000Z' },
      ],
      [{ contact_id: 'c1', status: 'won', updated_at: '2026-11-05T00:00:00.000Z' }],
      [{ ad_id: 'ad-1', label: null, amount: 100 }],
      NOW,
    )
    expect(result[0]).toMatchObject({ leadsCount: 2, wonCount: 1, cpaPerLead: 50, cpaPerSale: 100 })
  })

  it('returns an empty array when there is nothing at all', () => {
    expect(buildAdPerformance([], [], [], NOW)).toEqual([])
  })
})
