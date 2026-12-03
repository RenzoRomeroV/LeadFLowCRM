import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import {
  generateVideoStoryboard,
  type VideoStoryboardProduct,
} from '@/lib/ai/ad-video-storyboard'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const VIDEO_DURATION_SEC = 6

/**
 * POST /api/publicidad/generate-video-storyboard  (agent+)
 *
 * Body: { idea: string, caption: string, product_id?: string }
 * Returns: { storyboard } — a `VideoStoryboard` the client-side Ken
 * Burns renderer (`ken-burns-renderer.ts`) animates over the generated
 * image. Works with any configured provider (plain structured-text
 * call, not image generation).
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const userLimit = checkRateLimit(`ai-ad-generate:${userId}`, RATE_LIMITS.aiAdGenerate)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(
      `ai-ad-generate-acct:${accountId}`,
      RATE_LIMITS.aiAdGenerateAccount,
    )
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const idea = body && typeof body.idea === 'string' ? body.idea.trim() : ''
    if (!idea) {
      return NextResponse.json({ error: t('publicidad.ideaRequired') }, { status: 400 })
    }
    const caption = body && typeof body.caption === 'string' ? body.caption.trim() : idea
    const productId =
      body && typeof body.product_id === 'string' && body.product_id ? body.product_id : null

    let product: VideoStoryboardProduct | null = null
    if (productId) {
      const { data } = await supabase
        .from('products')
        .select('name')
        .eq('id', productId)
        .eq('account_id', accountId)
        .maybeSingle()
      product = data as VideoStoryboardProduct | null
    }

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[publicidad/generate-video-storyboard] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), {
        code: 'key_decrypt_failed',
        status: 400,
      })
    })
    if (!config) {
      return NextResponse.json(
        { error: t('ai.notConfigured'), code: 'ai_not_configured' },
        { status: 400 },
      )
    }

    const { storyboard, usage } = await generateVideoStoryboard(
      config,
      idea,
      caption,
      product,
      VIDEO_DURATION_SEC,
    )

    try {
      void logAiUsage(supabaseAdmin(), {
        accountId,
        conversationId: null,
        mode: 'ad_video_storyboard',
        provider: config.provider,
        model: config.model,
        usage,
      })
    } catch (logErr) {
      console.error('[publicidad/generate-video-storyboard] usage log skipped:', logErr)
    }

    return NextResponse.json({ storyboard })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
