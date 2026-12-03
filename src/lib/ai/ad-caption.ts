import { generateReply } from './generate'
import type { AiConfig } from './types'

export interface AdCaptionProduct {
  name: string
  description: string | null
  price: number | null
  currency: string
}

/**
 * System prompt for one-shot ad-copy generation (RQ2026-1001 Fase B).
 * Mirrors LeadFlow's `generate_ad_text()`: short, warm, a couple of
 * emojis, ends on a WhatsApp CTA without inventing a link, and —
 * crucially — hard-anchors to the real product's name/description/price
 * when one is selected, so the model can't invent a different product
 * or a different price than what the account actually sells.
 */
export function buildAdCaptionSystemPrompt(product: AdCaptionProduct | null): string {
  const rules = [
    'Eres un redactor publicitario para un pequeño negocio que vende por WhatsApp.',
    'Escribe el texto de un anuncio de Facebook/Instagram a partir de la idea que te da el usuario.',
    'Reglas: máximo 3-4 líneas, tono cálido y persuasivo, usa 1-2 emojis (sin exagerar),',
    'y termina con una llamada a la acción invitando a escribir por WhatsApp.',
    'No inventes un enlace ni un número de contacto: solo menciona "escríbenos por WhatsApp".',
    'Responde solo con el texto del anuncio, sin comillas ni explicaciones.',
  ]

  if (product) {
    rules.push(`El anuncio es sobre este producto real — no inventes otro ni cambies sus datos:`)
    rules.push(`Nombre: ${product.name}`)
    if (product.description) rules.push(`Descripción: ${product.description}`)
    if (product.price != null) rules.push(`Precio: ${product.price} ${product.currency}`)
  }

  return rules.join('\n')
}

/**
 * Generate the ad caption from the user's short idea. Reuses the
 * account's existing multi-provider chat engine (`generateReply`) —
 * unlike image generation, caption generation works with whatever
 * provider the account has configured (openai / anthropic /
 * openai_compatible), matching LeadFlow's own approach of routing
 * caption generation through the account's active chat engine.
 */
export async function generateAdCaption(
  config: AiConfig,
  idea: string,
  product: AdCaptionProduct | null,
): Promise<{ caption: string; usage: Awaited<ReturnType<typeof generateReply>>['usage'] }> {
  const result = await generateReply({
    config,
    systemPrompt: buildAdCaptionSystemPrompt(product),
    messages: [{ role: 'user', content: idea }],
  })
  return { caption: result.text.trim(), usage: result.usage }
}
