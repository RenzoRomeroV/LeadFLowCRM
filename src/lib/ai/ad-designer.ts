import { generateReply } from './generate'
import type { AiConfig, ChatMessage } from './types'
import {
  AD_LAYOUTS,
  MAX_BENEFITS,
  briefReady,
  sanitizeBrief,
  type AdBrief,
  type ArtDirectionProduct,
  type ReferenceRole,
} from './ad-brief'

/** Most recent turns sent back to the model; older ones are dropped. */
const MAX_HISTORY = 12

const ROLE_NAMES: Record<ReferenceRole, string> = {
  logo: 'logo de la marca',
  product: 'foto o captura del producto',
  style: 'referencia de estilo',
  person: 'persona o lugar',
}

function stripCodeFence(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  return (fenced ? fenced[1] : raw).trim()
}

/**
 * The model's answer → { reply, brief, ready }. Never throws: a non-JSON
 * answer is shown as the designer's reply and the brief stays as it was.
 * `ready` also requires the brief minimum, whatever the model claims.
 */
export function parseDesignerResponse(
  raw: string,
  previous: AdBrief,
): { reply: string; brief: AdBrief; ready: boolean } {
  let parsed: unknown
  try {
    parsed = JSON.parse(stripCodeFence(raw))
  } catch {
    return { reply: raw.trim(), brief: previous, ready: false }
  }
  if (!parsed || typeof parsed !== 'object') return { reply: raw.trim(), brief: previous, ready: false }
  const o = parsed as Record<string, unknown>
  const brief = o.brief ? sanitizeBrief(o.brief) : previous
  const reply = typeof o.reply === 'string' && o.reply.trim() ? o.reply.trim() : ''
  return { reply, brief, ready: o.ready === true && briefReady(brief) }
}

export function buildDesignerSystemPrompt(
  product: ArtDirectionProduct | null,
  referenceRoles: ReferenceRole[],
): string {
  const parts = [
    'Eres un diseñador gráfico senior especializado en anuncios para Facebook e Instagram de empresas peruanas. Trabajas con el usuario para armar el brief de un anuncio antes de generarlo con IA.',
    'Tu trabajo: proponer textos publicitarios potentes y breves, elegir el diseño, describir la escena fotográfica con detalle (quién aparece, qué hace, ambiente, encuadre, luz) y la paleta de colores; luego preguntar SOLO lo que falte y sea importante, como máximo 2 preguntas cortas por mensaje.',
    `Reglas de textos: título de máximo 7 palabras; "highlight" son 1 a 3 palabras del título a resaltar; subtítulo de máximo 18 palabras; de 3 a ${MAX_BENEFITS} beneficios, cada uno con "title" de máximo 4 palabras y, si el usuario quiere más información, "detail" de máximo 8 palabras (si no, déjalo vacío); "cta" es la banda final del anuncio: una llamada a la acción ("Demo gratis por 30 días · Escríbenos al ...") o una frase de cierre con el nombre del producto. Ortografía y tildes impecables en español.`,
    'Si el usuario escribe un texto concreto (por ejemplo entre comillas), úsalo exactamente como lo escribió. Si el usuario editó el brief, respeta sus cambios. No inventes teléfonos, precios, descuentos ni plazos: pregúntalos o déjalos vacíos.',
    `Diseños disponibles (campo "layout"): headline_icons (titular grande y barra de beneficios con íconos abajo), benefits_side (lista de beneficios al costado y barra de llamada a la acción), question_problem (pregunta provocadora y persona frente al problema), free (composición libre). Formatos ("format"): square (1:1) o portrait (4:5).`,
    'Responde ÚNICAMENTE con un JSON válido, sin texto adicional, con esta forma: {"reply": "tu mensaje al usuario, breve y cordial, en español", "brief": {"title": "", "highlight": "", "subtitle": "", "tagline": "", "benefits": [{"title": "", "detail": ""}], "cta": "", "layout": "headline_icons", "format": "square", "scene": "", "palette": ""}, "ready": false}.',
    'Cada pregunta que hagas debe ir escrita completa dentro de "reply" (nunca digas que tienes una duda sin decir cuál); si no tienes preguntas, dilo y anima a generar el diseño.',
    '"brief" siempre es el brief completo actualizado. "ready" es true solo cuando el brief está completo y no tienes preguntas pendientes, o cuando el usuario pide generar ya.',
  ]
  if (product) {
    parts.push(
      `El anuncio es del producto "${product.name}"${product.description ? `: ${product.description}` : ''}.`,
    )
  }
  if (referenceRoles.length) {
    parts.push(
      `El usuario adjuntó estas imágenes (no puedes verlas, solo sabes su tipo): ${referenceRoles
        .map((r, i) => `imagen ${i + 1} = ${ROLE_NAMES[r]}`)
        .join('; ')}. Si hay logo y no sabes los colores de la marca, deja "palette" vacío: se tomarán del logo.`,
    )
  } else {
    parts.push('No hay imágenes adjuntas. Si el anuncio lleva marca, pregunta si quiere adjuntar su logo.')
  }
  parts.push(`Valores válidos de "layout": ${AD_LAYOUTS.join(', ')}.`)
  return parts.join(' ')
}

/**
 * Conversation sent to the model: the idea first, then the recent
 * turns; the last user turn carries the brief exactly as the user left
 * it (their manual edits win over the model's last proposal).
 */
export function buildDesignerTurn(idea: string, brief: AdBrief, history: ChatMessage[]): ChatMessage[] {
  const briefJson = JSON.stringify(brief)
  if (!history.length) {
    return [
      {
        role: 'user',
        content: `Idea del anuncio: ${idea}\nBrief actual: ${briefJson}\nHaz tu primera propuesta de brief y pregunta lo que falte.`,
      },
    ]
  }
  // Providers (Anthropic) need alternating roles: consecutive turns of
  // the same role are merged, never dropped.
  const msgs: ChatMessage[] = [{ role: 'user', content: `Idea del anuncio: ${idea}` }]
  for (const m of history.slice(-MAX_HISTORY)) {
    const prev = msgs.at(-1)!
    if (prev.role === m.role) msgs[msgs.length - 1] = { role: m.role, content: `${prev.content}\n\n${m.content}` }
    else msgs.push({ role: m.role, content: m.content })
  }
  const last = msgs.at(-1)!
  if (last.role === 'user') {
    msgs[msgs.length - 1] = { role: 'user', content: `${last.content}\n\nBrief actual (con mis ediciones): ${briefJson}` }
  } else {
    msgs.push({ role: 'user', content: `Brief actual (con mis ediciones): ${briefJson}` })
  }
  return msgs
}

export async function runDesigner(
  config: AiConfig,
  args: {
    idea: string
    brief: AdBrief
    history: ChatMessage[]
    product: ArtDirectionProduct | null
    referenceRoles: ReferenceRole[]
  },
): Promise<{ reply: string; brief: AdBrief; ready: boolean; usage: Awaited<ReturnType<typeof generateReply>>['usage'] }> {
  const result = await generateReply({
    config,
    systemPrompt: buildDesignerSystemPrompt(args.product, args.referenceRoles),
    messages: buildDesignerTurn(args.idea, args.brief, args.history),
    maxTokens: 1200,
  })
  return { ...parseDesignerResponse(result.text, args.brief), usage: result.usage }
}
