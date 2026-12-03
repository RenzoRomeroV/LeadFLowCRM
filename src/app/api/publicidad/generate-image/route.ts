import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import {
  buildAdImagePrompt,
  generateAdImage,
  OPENAI_IMAGE_MODEL,
  type AdImageProduct,
  type AdImageReferenceFile,
} from '@/lib/ai/ad-image'
import { AD_FORMAT_SIZE, buildArtDirectionPrompt, sanitizeBrief, sanitizeReferences } from '@/lib/ai/ad-brief'
import { logAiImageUsage } from '@/lib/ai/usage'
import { AD_IMAGE_QUALITIES, type AdImageQuality } from '@/lib/ai/pricing'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { buildMediaPath } from '@/lib/storage/upload-media'
import { AiError } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const AD_MEDIA_BUCKET = 'ad-media'

// Image generation can take 20-40s; Vercel's default function timeout
// (10s on Hobby, varies by plan) would otherwise kill this well before
// OpenAI responds. Matches the convention in whatsapp/webhook and
// v1/broadcasts routes.
export const maxDuration = 120

/**
 * POST /api/publicidad/generate-image  (agent+)
 *
 * Body: { idea: string, product_id?: string, quality?: 'medium' | 'high',
 *         brief?: AdBrief, references?: { path, role }[] }  (see ad-brief.ts)
 * Returns: { path, url } — already uploaded to the `ad-media` bucket, so
 * the wizard can set `media_path` directly without a second client-side
 * upload step.
 *
 * Image generation is OpenAI-only (no Anthropic/compatible equivalent):
 * if the account's configured provider isn't `openai`, this returns a
 * distinct `openai_required` error code rather than silently using the
 * wrong key against the wrong API.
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
    // The quality the user confirmed in the cost warning; anything else
    // gets the cheaper one rather than silently costing more.
    const quality: AdImageQuality = AD_IMAGE_QUALITIES.includes(body?.quality) ? body.quality : 'medium'

    let product: AdImageProduct | null = null
    if (productId) {
      const { data } = await supabase
        .from('products')
        .select('name, description')
        .eq('id', productId)
        .eq('account_id', accountId)
        .maybeSingle()
      product = data as AdImageProduct | null
    }

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[publicidad/generate-image] loadAiConfig error:', err)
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
    if (config.provider !== 'openai') {
      return NextResponse.json(
        { error: t('publicidad.imageRequiresOpenAi'), code: 'openai_required' },
        { status: 400 },
      )
    }

    const admin = supabaseAdmin()

    // With a brief from the AI designer, the image follows its art
    // direction (texts, layout, format, reference images); without one,
    // the plain idea-to-photo prompt as before (also used by video).
    const brief = body?.brief ? sanitizeBrief(body.brief) : null
    const refs = brief ? sanitizeReferences(body?.references, accountId) : []
    const references: AdImageReferenceFile[] = []
    for (const ref of refs) {
      const { data, error } = await admin.storage.from(AD_MEDIA_BUCKET).download(ref.path)
      if (error || !data) {
        console.error('[publicidad/generate-image] reference download error:', error)
        return NextResponse.json({ error: t('publicidad.uploadFailed') }, { status: 400 })
      }
      references.push({ blob: data, filename: ref.path.split('/').pop() || 'reference.png' })
    }
    const prompt = brief
      ? buildArtDirectionPrompt(brief, refs.map((r) => r.role), product)
      : buildAdImagePrompt(idea, product)
    const generated = await generateAdImage(config.apiKey, prompt, quality, {
      size: brief ? AD_FORMAT_SIZE[brief.format] : undefined,
      references,
    })
    const { base64, usage } = generated

    // .jpg to match the jpeg output_format requested in generateAdImage —
    // Instagram's Content Publishing API only accepts JPEG for image_url.
    const path = buildMediaPath(accountId, 'ad-image.jpg', Date.now(), 'generated')
    const bytes = Buffer.from(base64, 'base64')
    const { error: uploadErr } = await admin.storage.from(AD_MEDIA_BUCKET).upload(path, bytes, {
      contentType: 'image/jpeg',
      upsert: false,
    })
    if (uploadErr) {
      console.error('[publicidad/generate-image] storage upload error:', uploadErr)
      return NextResponse.json({ error: t('publicidad.uploadFailed') }, { status: 500 })
    }

    const {
      data: { publicUrl },
    } = admin.storage.from(AD_MEDIA_BUCKET).getPublicUrl(path)

    // Fire-and-forget (RQ2026-1003 Fase C): the dedicated image logger
    // prices the image from the token usage OpenAI reported.
    void logAiImageUsage(admin, {
      accountId,
      conversationId: null,
      provider: 'openai',
      model: generated.model ?? OPENAI_IMAGE_MODEL,
      quality,
      usage,
    })

    return NextResponse.json({ path, url: publicUrl })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
