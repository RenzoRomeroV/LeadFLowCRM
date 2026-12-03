import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { generateAdCaption, type AdCaptionProduct } from '@/lib/ai/ad-caption'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/publicidad/generate-caption  (agent+)
 *
 * Body: { idea: string, product_id?: string }
 * Returns: { caption } — ad copy for the wizard's preview/body.
 *
 * Uses the account's configured provider/key (BYO) — unlike image
 * generation this works with any provider, since it's a plain chat call.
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
    const productId =
      body && typeof body.product_id === 'string' && body.product_id ? body.product_id : null

    let product: AdCaptionProduct | null = null
    if (productId) {
      const { data } = await supabase
        .from('products')
        .select('name, description, price, currency')
        .eq('id', productId)
        .eq('account_id', accountId)
        .maybeSingle()
      product = data as AdCaptionProduct | null
    }

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[publicidad/generate-caption] loadAiConfig error:', err)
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

    const { caption, usage } = await generateAdCaption(config, idea, product)

    try {
      void logAiUsage(supabaseAdmin(), {
        accountId,
        conversationId: null,
        mode: 'ad_caption',
        provider: config.provider,
        model: config.model,
        usage,
      })
    } catch (logErr) {
      console.error('[publicidad/generate-caption] usage log skipped:', logErr)
    }

    return NextResponse.json({ caption })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
