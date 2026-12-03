import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { runDesigner } from '@/lib/ai/ad-designer'
import { sanitizeBrief, sanitizeReferences, type ArtDirectionProduct } from '@/lib/ai/ad-brief'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError, type ChatMessage } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const MAX_MESSAGE_LENGTH = 2000

function sanitizeHistory(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return []
  const out: ChatMessage[] = []
  for (const m of raw.slice(-20)) {
    if (!m || typeof m !== 'object') continue
    const { role, content } = m as Record<string, unknown>
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' || !content.trim()) continue
    out.push({ role, content: content.trim().slice(0, MAX_MESSAGE_LENGTH) })
  }
  return out
}

/**
 * POST /api/publicidad/designer  (agent+)
 *
 * One turn of the AI ad designer chat (see
 * docs/superpowers/specs/2026-12-01-disenador-ia-publicidad-design.md).
 * Body: { idea, product_id?, brief?, messages?, references? }
 * Returns: { reply, brief, ready }. Any configured provider works — it
 * is a structured-text call; the image itself is generate-image's job.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const userLimit = checkRateLimit(`ai-ad-generate:${userId}`, RATE_LIMITS.aiAdGenerate)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-ad-generate-acct:${accountId}`, RATE_LIMITS.aiAdGenerateAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const idea = body && typeof body.idea === 'string' ? body.idea.trim() : ''
    if (!idea) {
      return NextResponse.json({ error: t('publicidad.ideaRequired') }, { status: 400 })
    }
    const productId = body && typeof body.product_id === 'string' && body.product_id ? body.product_id : null

    let product: ArtDirectionProduct | null = null
    if (productId) {
      const { data } = await supabase
        .from('products')
        .select('name, description')
        .eq('id', productId)
        .eq('account_id', accountId)
        .maybeSingle()
      product = data as ArtDirectionProduct | null
    }

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[publicidad/designer] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), { code: 'key_decrypt_failed', status: 400 })
    })
    if (!config) {
      return NextResponse.json({ error: t('ai.notConfigured'), code: 'ai_not_configured' }, { status: 400 })
    }

    const result = await runDesigner(config, {
      idea,
      brief: sanitizeBrief(body?.brief),
      history: sanitizeHistory(body?.messages),
      product,
      referenceRoles: sanitizeReferences(body?.references, accountId).map((r) => r.role),
    })

    try {
      void logAiUsage(supabaseAdmin(), {
        accountId,
        conversationId: null,
        mode: 'ad_designer',
        provider: config.provider,
        model: config.model,
        usage: result.usage,
      })
    } catch (logErr) {
      console.error('[publicidad/designer] usage log skipped:', logErr)
    }

    return NextResponse.json({ reply: result.reply, brief: result.brief, ready: result.ready })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
