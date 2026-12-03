import { describe, expect, it } from 'vitest'
import { buildDailyCostSeries } from './consumption-chart'

describe('buildDailyCostSeries', () => {
  it('buckets calls by day and category, converted to PEN', () => {
    const rows = buildDailyCostSeries(
      [
        { createdAt: '2026-11-20T10:00:00.000Z', mode: 'auto_reply', costUsd: 1 },
        { createdAt: '2026-11-20T11:00:00.000Z', mode: 'draft', costUsd: 2 },
        { createdAt: '2026-11-20T12:00:00.000Z', mode: 'ad_image', costUsd: 0.5 },
        { createdAt: '2026-11-21T09:00:00.000Z', mode: 'ad_caption', costUsd: 4 },
      ],
      3.8,
    )
    expect(rows).toHaveLength(2)
    expect(rows[0].date).toBe('2026-11-20')
    expect(rows[0].chat).toBeCloseTo(11.4, 5)
    expect(rows[0].image).toBeCloseTo(1.9, 5)
    expect(rows[0].caption).toBe(0)
    expect(rows[0].video).toBe(0)
    expect(rows[1].date).toBe('2026-11-21')
    expect(rows[1].caption).toBeCloseTo(15.2, 5)
  })

  it('skips unpriced (null cost) calls rather than treating them as zero-cost noise', () => {
    const rows = buildDailyCostSeries(
      [
        { createdAt: '2026-11-20T10:00:00.000Z', mode: 'auto_reply', costUsd: null },
        { createdAt: '2026-11-20T11:00:00.000Z', mode: 'auto_reply', costUsd: 1 },
      ],
      3.8,
    )
    expect(rows).toEqual([{ date: '2026-11-20', chat: 3.8, caption: 0, video: 0, image: 0 }])
  })

  it('returns dates sorted ascending', () => {
    const rows = buildDailyCostSeries(
      [
        { createdAt: '2026-11-22T10:00:00.000Z', mode: 'ad_video_storyboard', costUsd: 1 },
        { createdAt: '2026-11-20T10:00:00.000Z', mode: 'ad_video_storyboard', costUsd: 1 },
      ],
      1,
    )
    expect(rows.map((r) => r.date)).toEqual(['2026-11-20', '2026-11-22'])
  })

  it('returns an empty array for no calls', () => {
    expect(buildDailyCostSeries([], 3.8)).toEqual([])
  })
})
