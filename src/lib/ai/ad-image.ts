import { AiError } from './types'
import { providerHttpError, toNetworkError } from './providers/shared'
import { getT } from '@/lib/i18n/translate'
import type { AdImageQuality, ImageTokenUsage } from './pricing'

const t = getT('LibErrors')

const OPENAI_IMAGES_URL = 'https://api.openai.com/v1/images/generations'
// gpt-image-1-mini shut down 2026-12-01; OpenAI lists GPT-Image-2.6
// Sunburst or Flare as its replacement. Flare is the one the docs point
// to for "fast, high-quality everyday image generation" (same price).
export const OPENAI_IMAGE_MODEL = 'gpt-image-2.6-flare'
export const OPENAI_IMAGE_EDIT_MODEL = 'gpt-image-2.6-sunburst'
const OPENAI_IMAGE_EDITS_URL = 'https://api.openai.com/v1/images/edits'

// Image generation routinely takes 20-40s at 1024x1024 (observed, not a
// provider-documented figure), more at high quality — much longer than
// the 30s default chat timeout (`aiRequestTimeoutMs`), which would abort
// a normal request well before OpenAI finishes (and still bills for the
// image). Kept under the gateway's 120s proxy_read_timeout.
const IMAGE_REQUEST_TIMEOUT_MS = 110_000

export interface AdImageProduct {
  name: string
  description: string | null
}

/**
 * Meta-prompt for ad image generation (RQ2026-1001 Fase B), mirroring
 * LeadFlow's `generate_ad_image_ai()`: the user's short idea is expanded
 * into a full, detailed ad scene (composition/lighting/mood left to the
 * model), grounded in the real product when one is selected — never a
 * generic stock-photo product — and explicitly forbidden from rendering
 * any text, numbers or prices inside the image itself (that's the
 * caption's job, composited separately in the post, not baked into the
 * photo).
 */
export function buildAdImagePrompt(idea: string, product: AdImageProduct | null): string {
  const parts = [
    'Genera una fotografía publicitaria realista para redes sociales (Facebook/Instagram) a partir de esta idea:',
    `"${idea}"`,
    'Interpreta la idea y construye una escena completa y detallada: elige tú la composición, la iluminación y el ambiente que mejor la transmitan.',
  ]

  if (product) {
    parts.push(
      `La escena debe mostrar el producto real del negocio — no un producto genérico ni de otro rubro: "${product.name}"${
        product.description ? ` (${product.description})` : ''
      }.`,
    )
    parts.push(
      'Si el rubro lo permite, incluye personas reales interactuando con el producto de forma natural.',
    )
  }

  parts.push(
    'Muy importante: no incluyas, renderices ni dibujes ningún texto, números o precios dentro de la imagen — debe ser una fotografía limpia, sin letras ni logotipos superpuestos.',
  )

  return parts.join(' ')
}

interface OpenAiImageResponse {
  data?: { b64_json?: string }[]
  usage?: {
    input_tokens?: number
    output_tokens?: number
    input_tokens_details?: { text_tokens?: number; image_tokens?: number }
  }
}

function toUsage(raw: OpenAiImageResponse['usage']): ImageTokenUsage | null {
  if (!raw || typeof raw.output_tokens !== 'number') return null
  const details = raw.input_tokens_details ?? {}
  const image = details.image_tokens ?? 0
  const text = details.text_tokens ?? Math.max(0, (raw.input_tokens ?? 0) - image)
  return { textInputTokens: text, imageInputTokens: image, outputTokens: raw.output_tokens }
}

/**
 * Call OpenAI's image-generation endpoint directly with the account's
 * key. Image generation is OpenAI-only (no Anthropic/compatible
 * equivalent) — callers must have already checked `config.provider ===
 * 'openai'` before reaching here; this function trusts the key it's
 * given.
 */
export interface AdImageReferenceFile {
  blob: Blob
  filename: string
}

export async function generateAdImage(
  apiKey: string,
  prompt: string,
  quality: AdImageQuality = 'medium',
  opts: { size?: string; references?: AdImageReferenceFile[] } = {},
): Promise<{ base64: string; usage: ImageTokenUsage | null; model: string }> {
  const size = opts.size ?? '1024x1024'
  const references = opts.references ?? []
  // With reference images (logo, product, style) the edits endpoint takes
  // them as inputs; OpenAI points to Sunburst where precision with input
  // images matters. Same token price as Flare.
  const model = references.length ? OPENAI_IMAGE_EDIT_MODEL : OPENAI_IMAGE_MODEL
  // Instagram's Content Publishing API only accepts JPEG for `image_url`
  // (found in Fase C review: the default PNG output would make every
  // AI-generated image fail to publish to IG).
  const outputFormat = 'jpeg'

  let res: Response
  try {
    if (references.length) {
      const form = new FormData()
      form.set('model', model)
      form.set('prompt', prompt)
      form.set('size', size)
      form.set('quality', quality)
      form.set('n', '1')
      form.set('output_format', outputFormat)
      for (const ref of references) form.append('image[]', ref.blob, ref.filename)
      res = await fetch(OPENAI_IMAGE_EDITS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(IMAGE_REQUEST_TIMEOUT_MS),
      })
    } else {
      res = await fetch(OPENAI_IMAGES_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ model, prompt, size, quality, n: 1, output_format: outputFormat }),
        signal: AbortSignal.timeout(IMAGE_REQUEST_TIMEOUT_MS),
      })
    }
  } catch (err) {
    throw toNetworkError(err)
  }

  if (!res.ok) {
    throw await providerHttpError('OpenAI', res)
  }

  const data = (await res.json().catch(() => null)) as OpenAiImageResponse | null
  const base64 = data?.data?.[0]?.b64_json
  if (!base64) {
    throw new AiError(t('ai.emptyResponse', { provider: 'OpenAI' }), {
      code: 'empty_response',
    })
  }
  return { base64, usage: toUsage(data?.usage), model }
}
