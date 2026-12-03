import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiProvider, AiUsage } from './types'
import { estimateImageCostUsd, estimateTokenCostUsd, type AdImageQuality, type ImageTokenUsage } from './pricing'

export interface LogAiUsageArgs {
  accountId: string
  /** Null for a draft not tied to one thread, or when the row was
   *  deleted between generation and logging. */
  conversationId: string | null
  mode: 'auto_reply' | 'draft' | 'ad_caption' | 'ad_video_storyboard' | 'ad_designer'
  provider: AiProvider
  model: string
  /** Provider usage; a no-op when null (nothing worth recording). */
  usage: AiUsage | null
}

/**
 * Best-effort append to `ai_usage_log` — one row per LLM call, for cost
 * visibility on the account's BYO key. NEVER throws: usage accounting
 * must not fail a reply the customer is waiting on, so any DB error is
 * logged and swallowed. Skips entirely when the provider didn't report
 * usage (we'd only be writing zeros).
 *
 * Pass the service-role admin client from the webhook, or the RLS-scoped
 * SSR client from a route — writes land either way (there's no
 * `authenticated` INSERT policy, so an SSR write relies on the service
 * role; callers that must persist from a route should pass the admin
 * client).
 */
export async function logAiUsage(
  db: SupabaseClient,
  args: LogAiUsageArgs,
): Promise<void> {
  if (!args.usage) return
  try {
    const costUsd = estimateTokenCostUsd(
      args.provider,
      args.model,
      args.usage.promptTokens,
      args.usage.completionTokens,
    )
    const { error } = await db.from('ai_usage_log').insert({
      account_id: args.accountId,
      conversation_id: args.conversationId,
      mode: args.mode,
      provider: args.provider,
      model: args.model,
      prompt_tokens: args.usage.promptTokens,
      completion_tokens: args.usage.completionTokens,
      total_tokens: args.usage.totalTokens,
      cost_usd: costUsd,
    })
    if (error) {
      console.error('[ai usage] log insert failed:', error)
    }
  } catch (err) {
    console.error('[ai usage] log insert threw:', err)
  }
}

export interface LogAiImageUsageArgs {
  accountId: string
  conversationId: string | null
  provider: AiProvider
  model: string
  /** Token-billed models: the usage OpenAI reported (null = not sent). */
  usage?: ImageTokenUsage | null
  quality?: AdImageQuality
}

/**
 * Best-effort append to `ai_usage_log` for an image
 * generation call (RQ2026-1003 Fase C) — billed per image, not per
 * token, so `prompt_tokens`/`completion_tokens`/`total_tokens` are all
 * 0 and `cost_usd` comes from the flat per-image price instead. Same
 * never-throws contract as `logAiUsage`.
 */
export async function logAiImageUsage(
  db: SupabaseClient,
  args: LogAiImageUsageArgs,
): Promise<void> {
  try {
    const costUsd = estimateImageCostUsd(args.provider, args.model, {
      usage: args.usage,
      quality: args.quality,
    })
    const input = args.usage ? args.usage.textInputTokens + args.usage.imageInputTokens : 0
    const output = args.usage?.outputTokens ?? 0
    const { error } = await db.from('ai_usage_log').insert({
      account_id: args.accountId,
      conversation_id: args.conversationId,
      mode: 'ad_image',
      provider: args.provider,
      model: args.model,
      prompt_tokens: input,
      completion_tokens: output,
      total_tokens: input + output,
      cost_usd: costUsd,
    })
    if (error) {
      console.error('[ai usage] image log insert failed:', error)
    }
  } catch (err) {
    console.error('[ai usage] image log insert threw:', err)
  }
}
