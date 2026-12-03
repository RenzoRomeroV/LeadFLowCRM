import { describe, expect, it } from 'vitest'
import { breakdownByAccount } from './consumption'

describe('breakdownByAccount', () => {
  it('buckets cost by mode into the 4 Consumo categories', () => {
    const result = breakdownByAccount([
      { account_id: 'acct-1', mode: 'auto_reply', cost_usd: 1, created_at: 'x' },
      { account_id: 'acct-1', mode: 'draft', cost_usd: 2, created_at: 'x' },
      { account_id: 'acct-1', mode: 'ad_caption', cost_usd: 3, created_at: 'x' },
      { account_id: 'acct-1', mode: 'ad_video_storyboard', cost_usd: 4, created_at: 'x' },
      { account_id: 'acct-1', mode: 'ad_image', cost_usd: 5, created_at: 'x' },
    ])
    expect(result.get('acct-1')).toEqual({
      chatCostUsd: 3,
      captionCostUsd: 3,
      videoCostUsd: 4,
      imageCostUsd: 5,
      totalCostUsd: 15,
      hasUnpricedCalls: false,
    })
  })

  it('flags hasUnpricedCalls without counting a null cost in the total', () => {
    const result = breakdownByAccount([
      { account_id: 'acct-1', mode: 'auto_reply', cost_usd: 1, created_at: 'x' },
      { account_id: 'acct-1', mode: 'auto_reply', cost_usd: null, created_at: 'x' },
    ])
    expect(result.get('acct-1')).toMatchObject({ totalCostUsd: 1, hasUnpricedCalls: true })
  })

  it('keeps separate accounts separate', () => {
    const result = breakdownByAccount([
      { account_id: 'acct-1', mode: 'auto_reply', cost_usd: 1, created_at: 'x' },
      { account_id: 'acct-2', mode: 'ad_image', cost_usd: 2, created_at: 'x' },
    ])
    expect(result.get('acct-1')?.totalCostUsd).toBe(1)
    expect(result.get('acct-2')?.totalCostUsd).toBe(2)
  })
})
