import { describe, expect, it } from 'vitest'
import { adImageEstimateUsd, estimateTokenCostUsd, estimateImageCostUsd } from './pricing'

describe('estimateTokenCostUsd', () => {
  it('computes cost for a known (provider, model) pair', () => {
    // openai gpt-5.4-mini: $0.75/1M input, $4.50/1M output (confirmed in
    // production for this exact account, per the ported pricing table).
    const cost = estimateTokenCostUsd('openai', 'gpt-5.4-mini', 1_000_000, 1_000_000)
    expect(cost).toBeCloseTo(0.75 + 4.5, 5)
  })

  it('returns null for a model not in the pricing table (BYO, unconfirmed price)', () => {
    expect(estimateTokenCostUsd('openai', 'some-custom-byo-model', 1000, 1000)).toBeNull()
  })

  it('returns null when token counts are missing', () => {
    expect(estimateTokenCostUsd('openai', 'gpt-5.4-mini', null, null)).toBeNull()
  })
})

describe('estimateImageCostUsd', () => {
  it('computes a flat per-image cost for a known model', () => {
    // gpt-image-1-mini: $0.011/image (confirmed against OpenAI's pricing
    // page — see src/lib/ai/pricing.ts's own sourcing note).
    expect(estimateImageCostUsd('openai', 'gpt-image-1-mini')).toBeCloseTo(0.011, 5)
  })

  it('returns null for an unknown image model', () => {
    expect(estimateImageCostUsd('openai', 'dall-e-9000')).toBeNull()
  })

  // GPT-Image-2.6 is token-billed (OpenAI pricing page): text input $5,
  // image input $8, image output $30 per 1M tokens.
  it('prices GPT-Image-2.6 Flare from the tokens OpenAI reports', () => {
    const cost = estimateImageCostUsd('openai', 'gpt-image-2.6-flare', {
      usage: { textInputTokens: 1_000_000, imageInputTokens: 1_000_000, outputTokens: 1_000_000 },
    })
    expect(cost).toBeCloseTo(5 + 8 + 30, 5)
  })

  it('falls back to the per-quality estimate when OpenAI reports no usage', () => {
    expect(estimateImageCostUsd('openai', 'gpt-image-2.6-flare', { usage: null, quality: 'high' })).toBeCloseTo(
      adImageEstimateUsd('high'),
      5,
    )
    expect(estimateImageCostUsd('openai', 'gpt-image-2.6-flare')).toBeCloseTo(adImageEstimateUsd('medium'), 5)
  })
})

describe('adImageEstimateUsd (shown to the user before generating)', () => {
  it('costs more at high quality than at medium', () => {
    expect(adImageEstimateUsd('high')).toBeGreaterThan(adImageEstimateUsd('medium'))
    expect(adImageEstimateUsd('medium')).toBeGreaterThan(0)
  })
})
