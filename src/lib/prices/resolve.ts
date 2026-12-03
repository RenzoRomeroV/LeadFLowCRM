import type { SupabaseClient } from '@supabase/supabase-js'
import { loadEmbeddingsKey } from '@/lib/ai/config'
import { ingestDocument } from '@/lib/ai/knowledge'
import { MAX_PRICE } from './compare'

export type ReplaceResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'excerpt_not_found' | 'excerpt_ambiguous' | 'price_not_in_excerpt' }

const NUM_RE = /\d+(?:[.,]\d+)?/g
const CURRENCY_BEFORE_RE = /(?:S\/\.?|\$|PEN)\s*$/i
const CURRENCY_AFTER_RE = /^\s*(?:soles?\b)/i

function parseNum(raw: string): number {
  return Number(raw.replace(',', '.'))
}

/** Un número que no es un precio: parte de una fecha, un porcentaje o pegado a letras. */
function isNoise(before: string, after: string): boolean {
  if (/\d[/-]$/.test(before) || /^[/-]\d/.test(after)) return true
  if (/^\s*%/.test(after)) return true
  if (/[A-Za-z]$/.test(before) && !CURRENCY_BEFORE_RE.test(before)) return true
  if (/^[A-Za-z]/.test(after)) return true
  return false
}

/**
 * Reemplaza el precio viejo dentro de un fragmento EXACTO del texto. El
 * fragmento debe aparecer exactamente una vez; si no, no se toca nada.
 * Prefiere el número con marca de moneda; ignora fechas, porcentajes y
 * números pegados a letras.
 */
export function replaceInExcerpt(
  sourceText: string,
  excerpt: string,
  oldPrice: number,
  newPrice: number,
): ReplaceResult {
  if (!excerpt) return { ok: false, reason: 'excerpt_not_found' }
  const first = sourceText.indexOf(excerpt)
  if (first === -1) return { ok: false, reason: 'excerpt_not_found' }
  if (sourceText.indexOf(excerpt, first + 1) !== -1) return { ok: false, reason: 'excerpt_ambiguous' }

  let pick: RegExpMatchArray | null = null
  let fallback: RegExpMatchArray | null = null
  for (const m of excerpt.matchAll(NUM_RE)) {
    if (Math.abs(parseNum(m[0]) - oldPrice) > 0.005) continue
    const idx = m.index ?? 0
    const before = excerpt.slice(0, idx)
    const after = excerpt.slice(idx + m[0].length)
    if (CURRENCY_BEFORE_RE.test(before) || CURRENCY_AFTER_RE.test(after)) {
      pick = m
      break
    }
    if (!fallback && !isNoise(before, after)) fallback = m
  }
  const m = pick ?? fallback
  if (!m) return { ok: false, reason: 'price_not_in_excerpt' }

  const sep = m[0].includes(',') ? ',' : '.'
  const hasDecimals = /[.,]/.test(m[0])
  const decimals = hasDecimals ? m[0].length - m[0].search(/[.,]/) - 1 : 0
  let next: string
  if (!hasDecimals && Number.isInteger(newPrice)) next = String(newPrice)
  else next = newPrice.toFixed(Math.max(2, decimals)).replace('.', sep)
  const idx = m.index ?? 0
  const replaced = excerpt.slice(0, idx) + next + excerpt.slice(idx + m[0].length)
  return { ok: true, text: sourceText.slice(0, first) + replaced + sourceText.slice(first + excerpt.length) }
}

type Mention = { source: 'instructions' | 'knowledge'; document_id: string | null; price: number; excerpt: string }
type ConflictRow = {
  id: string
  product_id: string | null
  product_price: number | string | null
  mentions: Mention[] | null
  status: 'open' | 'resolved' | 'ignored'
}

export type SkipReason =
  | 'excerpt_not_found'
  | 'excerpt_ambiguous'
  | 'price_not_in_excerpt'
  | 'source_not_found'
  | 'save_failed'
  | 'reindex_failed'
  | 'error'

export type ResolveArgs = {
  accountId: string
  conflictId: string
  actorUserId: string
  action: 'use_products' | 'set_price' | 'ignore'
  price?: number
}
export type ResolveResult =
  | { ok: true; skipped: Array<{ source: string; documentId: string | null; reason: SkipReason }> }
  | { ok: false; error: 'not_found' | 'not_open' | 'no_product_price' | 'invalid_price' | 'save_failed' }

export async function resolveConflict(db: SupabaseClient, args: ResolveArgs): Promise<ResolveResult> {
  const { accountId, conflictId, actorUserId, action } = args
  const { data, error } = await db
    .from('price_conflicts')
    .select('id, product_id, product_price, mentions, status')
    .eq('account_id', accountId)
    .eq('id', conflictId)
    .maybeSingle()
  if (error) console.error('[prices] resolve: lectura falló', error)
  const conflict = data as ConflictRow | null
  if (!conflict) return { ok: false, error: 'not_found' }
  if (conflict.status !== 'open') return { ok: false, error: 'not_open' }

  if (action === 'ignore') {
    const { error: upErr } = await db
      .from('price_conflicts')
      .update({ status: 'ignored' })
      .eq('account_id', accountId)
      .eq('id', conflictId)
    if (upErr) {
      console.error('[prices] resolve: ignorar falló', upErr)
      return { ok: false, error: 'save_failed' }
    }
    return { ok: true, skipped: [] }
  }

  let target: number
  if (action === 'use_products') {
    // Precio VIVO del producto (el de la foto del escaneo pudo cambiar).
    let live: unknown = conflict.product_price
    if (conflict.product_id) {
      const { data: prod, error: prodErr } = await db
        .from('products')
        .select('price')
        .eq('account_id', accountId)
        .eq('id', conflict.product_id)
        .maybeSingle()
      if (prodErr) console.error('[prices] resolve: lectura del producto falló', prodErr)
      live = (prod as { price: number | string | null } | null)?.price ?? null
    }
    target = live == null ? NaN : Number(live)
    if (!Number.isFinite(target) || target <= 0) return { ok: false, error: 'no_product_price' }
  } else {
    target = Number(args.price)
    if (!Number.isFinite(target) || target <= 0 || target > MAX_PRICE) return { ok: false, error: 'invalid_price' }
    target = Math.round(target * 100) / 100
    if (conflict.product_id) {
      const { error: pErr } = await db
        .from('products')
        .update({ price: target })
        .eq('account_id', accountId)
        .eq('id', conflict.product_id)
      if (pErr) {
        console.error('[prices] resolve: actualizar producto falló', pErr)
        return { ok: false, error: 'save_failed' }
      }
    }
  }

  const skipped: Array<{ source: string; documentId: string | null; reason: SkipReason }> = []
  // Menciones que siguen sin actualizar por un problema del texto (se revisan a mano).
  const unresolved: Mention[] = []
  const mentions = conflict.mentions ?? []
  // Varias menciones pueden caer en el mismo texto: se aplican en cadena.
  const texts = new Map<string, string | null>()
  const applied = new Map<string, Mention>() // key -> primera mención aplicada (para reportar)
  const keyOf = (m: Mention) => (m.source === 'instructions' ? 'instructions' : `doc:${m.document_id}`)

  for (const m of mentions) {
    if (m.source === 'knowledge' && !m.document_id) {
      skipped.push({ source: m.source, documentId: null, reason: 'source_not_found' })
      unresolved.push(m)
      continue
    }
    const key = keyOf(m)
    try {
      if (!texts.has(key)) {
        if (m.source === 'instructions') {
          const { data: cfg } = await db.from('ai_configs').select('system_prompt').eq('account_id', accountId).maybeSingle()
          texts.set(key, (cfg as { system_prompt: string | null } | null)?.system_prompt ?? null)
        } else {
          const { data: doc } = await db
            .from('ai_knowledge_documents')
            .select('content')
            .eq('account_id', accountId)
            .eq('id', m.document_id)
            .maybeSingle()
          texts.set(key, (doc as { content: string | null } | null)?.content ?? null)
        }
      }
      const current = texts.get(key)
      if (current == null) {
        skipped.push({ source: m.source, documentId: m.document_id, reason: 'source_not_found' })
        unresolved.push(m)
        continue
      }
      const r = replaceInExcerpt(current, m.excerpt, Number(m.price), target)
      if (!r.ok) {
        skipped.push({ source: m.source, documentId: m.document_id, reason: r.reason })
        unresolved.push(m)
        continue
      }
      texts.set(key, r.text)
      if (!applied.has(key)) applied.set(key, m)
    } catch (err) {
      console.error('[prices] resolve: mención falló', err)
      skipped.push({ source: m.source, documentId: m.document_id, reason: 'error' })
      unresolved.push(m)
    }
  }

  let saveFailed = false
  let savedCount = 0
  for (const [key, m] of applied) {
    const text = texts.get(key) as string
    try {
      if (key === 'instructions') {
        const { error: e } = await db.from('ai_configs').update({ system_prompt: text }).eq('account_id', accountId)
        if (e) throw e
        savedCount++
      } else {
        const documentId = m.document_id as string
        const { error: e } = await db
          .from('ai_knowledge_documents')
          .update({ content: text })
          .eq('account_id', accountId)
          .eq('id', documentId)
        if (e) throw e
        savedCount++
        try {
          const { key: embeddingsApiKey } = await loadEmbeddingsKey(db, accountId)
          await ingestDocument(db, accountId, { embeddingsApiKey }, documentId, text)
        } catch (err) {
          console.error('[prices] resolve: reindexado falló', err)
          skipped.push({ source: m.source, documentId, reason: 'reindex_failed' })
        }
      }
    } catch (err) {
      console.error('[prices] resolve: guardado falló', err)
      saveFailed = true
      skipped.push({ source: m.source, documentId: m.document_id, reason: 'save_failed' })
    }
  }

  // Sin nada guardado: si todas las menciones quedaron por motivos de texto, no es un fallo
  // de guardado; el conflicto sigue abierto para revisarlo a mano.
  if (saveFailed || (savedCount === 0 && unresolved.length === 0)) return { ok: false, error: 'save_failed' }

  // Quedan fragmentos que no se pudieron reemplazar por el texto: el conflicto sigue abierto,
  // acotado a esas menciones, con el precio objetivo como precio de Productos.
  if (unresolved.length > 0) {
    const { error: keepErr } = await db
      .from('price_conflicts')
      .update({ mentions: unresolved, product_price: target })
      .eq('account_id', accountId)
      .eq('id', conflictId)
    if (keepErr) {
      console.error('[prices] resolve: acotar conflicto falló', keepErr)
      return { ok: false, error: 'save_failed' }
    }
    return { ok: true, skipped }
  }

  const { error: upErr } = await db
    .from('price_conflicts')
    .update({ status: 'resolved', resolved_price: target, resolved_by: actorUserId })
    .eq('account_id', accountId)
    .eq('id', conflictId)
  if (upErr) {
    console.error('[prices] resolve: marcar resuelto falló', upErr)
    return { ok: false, error: 'save_failed' }
  }
  return { ok: true, skipped }
}
