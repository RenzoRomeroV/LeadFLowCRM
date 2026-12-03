import { generateReply } from '@/lib/ai/generate'
import type { AiConfig } from '@/lib/ai/types'
import type { RawMention } from './compare'

export interface PriceSource {
  source: 'instructions' | 'knowledge'
  documentId: string | null
  title: string
  text: string
}

const MAX_CHARS = 30000
const MAX_EXCERPT = 80
/** Salida larga: un menú real puede traer decenas de menciones. */
const EXTRACT_MAX_TOKENS = 4000
const EXTRACT_TIMEOUT_MS = 60_000
const MAX_CATALOG_NAMES = 300

function buildSystemPrompt(catalogNames: string[]): string {
  const names = catalogNames
    .map((n) => n.trim())
    .filter(Boolean)
    .slice(0, MAX_CATALOG_NAMES)
  const catalog = names.length
    ? `
Catálogo de productos activos (nombres exactos): ${names.join(' | ')}
Si una mención es el mismo artículo que uno del catálogo, usa EXACTAMENTE el nombre del catálogo en "product" (manteniendo las reglas de variantes de abajo); si no coincide con ninguno, usa el nombre tal como aparece en el texto.`
    : ''
  return `Eres un extractor de precios. Recibirás el texto de UNA fuente de un negocio (instrucciones o un documento de conocimiento), identificada con una etiqueta corta como S1.
Devuelve SOLO un JSON, sin texto adicional, con este formato exacto:
{"mentions":[{"product":"nombre del producto","price":12.5,"source":"S1","excerpt":"fragmento"}]}
Reglas:
- "source" es SOLO la etiqueta de la fuente (por ejemplo S1). No inventes identificadores.
- Incluye cada mención de un precio de un producto o servicio concreto.
- "excerpt" debe ser un fragmento COPIADO LITERAL del texto (máximo ${MAX_EXCERPT} caracteres) que contenga el precio. No lo reescribas.
- "price" es un número (sin símbolo de moneda).
- Ignora precios de ofertas o promociones con fecha ya vencida.
- Ignora rangos de precios ("de 10 a 15").
- No extraigas como el mismo producto: ofertas o promociones vigentes con fecha, combos, ni variantes de tamaño o porción (entero, medio, ¼); usa el nombre completo de la variante.
- Si no hay precios, devuelve {"mentions":[]}.${catalog}`
}

function trimSources(sources: PriceSource[]): { out: PriceSource[]; truncated: boolean } {
  let left = MAX_CHARS
  const ordered = [
    ...sources.filter((s) => s.source === 'instructions'),
    ...sources.filter((s) => s.source !== 'instructions'),
  ]
  const out: PriceSource[] = []
  let truncated = false
  for (const s of ordered) {
    if (left <= 0) {
      if (s.text.length > 0) truncated = true
      continue
    }
    const text = s.text.slice(0, left)
    if (text.length < s.text.length) truncated = true
    left -= text.length
    out.push({ ...s, text })
  }
  return { out, truncated }
}

function parseJson(raw: string): unknown {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end <= start) return null
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    return null
  }
}

export interface ExtractResult {
  /** null cuando TODAS las fuentes fallaron (o eran ilegibles). */
  mentions: RawMention[] | null
  totalTokens: number | null
  /** Texto recortado por el tope de caracteres. */
  truncated: boolean
  /** Alguna fuente falló o fue ilegible: el escaneo es incompleto. */
  partial: boolean
}

/**
 * Extrae menciones de precio, una llamada por fuente. La IA devuelve etiquetas
 * cortas (S1, S2…) que se mapean aquí a {source, documentId}: nunca UUIDs.
 */
export async function extractPriceMentions(
  config: AiConfig,
  sources: PriceSource[],
  catalogNames: string[] = [],
): Promise<ExtractResult> {
  const { out: trimmed, truncated } = trimSources(sources)
  if (trimmed.length === 0) return { mentions: [], totalTokens: null, truncated, partial: false }

  const systemPrompt = buildSystemPrompt(catalogNames)
  const mentions: RawMention[] = []
  let totalTokens: number | null = null
  let failed = 0

  for (let i = 0; i < trimmed.length; i++) {
    const src = trimmed[i]
    const tag = `S${i + 1}`
    const content = `### FUENTE ${tag} (${src.title})
${src.text}`
    let text: string
    try {
      const result = await generateReply({
        config,
        systemPrompt,
        messages: [{ role: 'user', content }],
        maxTokens: EXTRACT_MAX_TOKENS,
        timeoutMs: EXTRACT_TIMEOUT_MS,
      })
      if (result.usage?.totalTokens != null) totalTokens = (totalTokens ?? 0) + result.usage.totalTokens
      text = result.text
    } catch (err) {
      console.error('[prices] extract: la llamada falló', { tag, err })
      failed++
      continue
    }

    const parsed = parseJson(text) as { mentions?: unknown } | null
    if (!parsed || !Array.isArray(parsed.mentions)) {
      console.error('[prices] extract: respuesta ilegible', { tag })
      failed++
      continue
    }
    for (const item of parsed.mentions as unknown[]) {
      if (!item || typeof item !== 'object') continue
      const it = item as Record<string, unknown>
      const product = typeof it.product === 'string' ? it.product.trim() : ''
      const price = typeof it.price === 'number' ? it.price : Number(it.price)
      const excerpt = typeof it.excerpt === 'string' ? it.excerpt : ''
      if (!product || !excerpt || !Number.isFinite(price) || price < 0) continue
      if (excerpt.length > MAX_EXCERPT) continue
      // Esta llamada solo tenía una fuente: la etiqueta que devuelva el modelo se ignora
      // y la mención se asigna a esa fuente (el fragmento igual debe aparecer literal).
      if (!src.text.includes(excerpt)) continue
      mentions.push({ product, price, source: src.source, documentId: src.documentId, excerpt })
    }
  }

  if (failed === trimmed.length) return { mentions: null, totalTokens, truncated, partial: true }
  return { mentions, totalTokens, truncated, partial: failed > 0 }
}
