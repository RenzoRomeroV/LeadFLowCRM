/**
 * AI call pricing table, in USD (RQ2026-1003 Fase C "Consumo").
 *
 * `PRICING` only has the models this project actually defaults to or
 * has seen in real use — an account can type any free-text string into
 * `ai_configs.model` (BYO), so a model outside this table is EXPECTED,
 * not a bug: every function here returns `null` ("uncosted") rather
 * than a fabricated number. Keeping this table current is manual work
 * — provider rates change; review periodically against their official
 * pricing pages. Ported from the old LeadFlow backend's
 * `backend/app/services_comercial/ai_pricing.py`, which was itself
 * reviewed 2026-11-09 against production usage of this exact project
 * (`gpt-5.4-mini` is literally this repo's own default OpenAI model —
 * see `AI_PROVIDER_DEFAULT_MODEL` in `./defaults.ts`).
 */

interface TokenPricing {
  kind: 'token'
  /** USD per 1,000,000 input/prompt tokens. */
  inputPer1M: number
  /** USD per 1,000,000 output/completion tokens. */
  outputPer1M: number
}

interface ImagePricing {
  kind: 'imageFlat'
  /** USD per generated image, at this project's fixed 1024x1024 size. */
  pricePerImage: number
}

/** Tokens an image generation consumed, as OpenAI reports them in `usage`. */
export interface ImageTokenUsage {
  textInputTokens: number
  imageInputTokens: number
  outputTokens: number
}

export type AdImageQuality = 'medium' | 'high'
export const AD_IMAGE_QUALITIES: readonly AdImageQuality[] = ['medium', 'high']

/**
 * Per-image estimate shown to the user BEFORE generating (the real cost
 * is only known from the response's token usage). OpenAI publishes no
 * per-image table for GPT-Image-2.6, which shares GPT-Image-2's token
 * rates; these are GPT-Image-2's documented 1024x1024 figures (medium
 * $0.053, high $0.211), rounded up so the warning never undersells.
 */
const AD_IMAGE_ESTIMATE_USD: Record<AdImageQuality, number> = { medium: 0.06, high: 0.22 }

export function adImageEstimateUsd(quality: AdImageQuality): number {
  return AD_IMAGE_ESTIMATE_USD[quality]
}

interface ImageTokenPricing {
  kind: 'imageToken'
  /** USD per 1,000,000 tokens, from OpenAI's pricing page (Images, Standard). */
  textInputPer1M: number
  imageInputPer1M: number
  outputPer1M: number
}

const PRICING: Record<string, TokenPricing | ImagePricing | ImageTokenPricing> = {
  // GPT-Image-2.6 (Flare and Sunburst share rates): text input $5,
  // image input $8, image output $30 per 1M tokens — OpenAI pricing
  // page, checked 2026-12-01. gpt-image-1-mini shut down that same day.
  'openai:gpt-image-2.6-flare': { kind: 'imageToken', textInputPer1M: 5, imageInputPer1M: 8, outputPer1M: 30 },
  'openai:gpt-image-2.6-sunburst': { kind: 'imageToken', textInputPer1M: 5, imageInputPer1M: 8, outputPer1M: 30 },
  'openai:gpt-4o-mini': { kind: 'token', inputPer1M: 0.15, outputPer1M: 0.6 },
  // Confirmed in real production use of this project 2026-11-09 — not
  // a generic default, this is what the account actually had configured.
  'openai:gpt-5.4-mini': { kind: 'token', inputPer1M: 0.75, outputPer1M: 4.5 },
  // $0.011/image at 1024x1024 "medium" quality — confirmed against
  // OpenAI's own pricing page; matches this project's own
  // src/lib/ai/ad-image.ts, which calls this exact model at this exact
  // size with no explicit quality (API default).
  'openai:gpt-image-1-mini': { kind: 'imageFlat', pricePerImage: 0.011 },
  'anthropic:claude-3-5-haiku-latest': { kind: 'token', inputPer1M: 0.8, outputPer1M: 4.0 },
}

function lookup(provider: string, model: string): TokenPricing | ImagePricing | ImageTokenPricing | undefined {
  return PRICING[`${provider}:${model}`]
}

/** Cost in USD for a token-metered call, or `null` if the (provider,
 *  model) pair isn't in the pricing table or token counts are missing. */
export function estimateTokenCostUsd(
  provider: string,
  model: string,
  promptTokens: number | null | undefined,
  completionTokens: number | null | undefined,
): number | null {
  const entry = lookup(provider, model)
  if (!entry || entry.kind !== 'token') return null
  if (promptTokens == null || completionTokens == null) return null
  return (promptTokens * entry.inputPer1M + completionTokens * entry.outputPer1M) / 1_000_000
}

/** Cost in USD for one generated image, or `null` if the (provider,
 *  model) pair isn't in the pricing table. Token-billed models use the
 *  usage OpenAI reported; without it, the per-quality estimate. */
export function estimateImageCostUsd(
  provider: string,
  model: string,
  opts: { usage?: ImageTokenUsage | null; quality?: AdImageQuality } = {},
): number | null {
  const entry = lookup(provider, model)
  if (!entry) return null
  if (entry.kind === 'imageFlat') return entry.pricePerImage
  if (entry.kind !== 'imageToken') return null
  const u = opts.usage
  if (!u) return adImageEstimateUsd(opts.quality ?? 'medium')
  return (
    (u.textInputTokens * entry.textInputPer1M +
      u.imageInputTokens * entry.imageInputPer1M +
      u.outputTokens * entry.outputPer1M) /
    1_000_000
  )
}
