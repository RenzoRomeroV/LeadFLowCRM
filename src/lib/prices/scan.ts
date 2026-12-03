import type { SupabaseClient } from '@supabase/supabase-js'
import { loadAiConfig } from '@/lib/ai/config'
import { loadPaymentSettingsRaw } from '@/lib/payments/config'
import { loadPriceSettings } from './config'
import { extractPriceMentions, type PriceSource } from './extract'
import { findConflicts, normalizeProductName } from './compare'

type Row = {
  id: string
  product_name: string
  status: 'open' | 'ignored'
  product_price: number | string | null
  mentions: Array<{ source: string; document_id: string | null; price: number }> | null
}

/** Firma de precios + menciones para saber si un conflicto ignorado cambió. */
function signature(
  productPrice: number | string | null,
  mentions: Array<{ source: string; document_id: string | null; price: number }> | null,
): string {
  const ms = (mentions ?? []).map((m) => `${m.source}|${m.document_id ?? ''}|${Number(m.price)}`).sort()
  return JSON.stringify([productPrice == null ? null : Number(productPrice), ms])
}

/** Mínimo entre escaneos de una misma cuenta (los guardados seguidos se juntan). */
const SCAN_COOLDOWN_MS = 60_000

export type ScanResult =
  | { open: number; resolved: number }
  | { skipped: 'ai_inactive' | 'not_enabled' | 'cooldown' }
  | { error: 'scan_failed' }

/**
 * Escanea instrucciones + conocimiento + productos y sincroniza
 * `price_conflicts`. Nunca lanza. Solo corre si la cuenta usa productos /
 * verificación de precios o tiene cobros activos; no escribe `ai_usage_log`.
 */
export async function scanPriceConflicts(
  db: SupabaseClient,
  accountId: string,
): Promise<ScanResult> {
  try {
    const [priceSettings, paymentSettings] = await Promise.all([
      loadPriceSettings(db, accountId),
      loadPaymentSettingsRaw(db, accountId),
    ])
    const enabled =
      priceSettings?.use_products === true ||
      priceSettings?.verify_prices === true ||
      paymentSettings?.enabled === true
    if (!enabled) return { skipped: 'not_enabled' }

    const config = await loadAiConfig(db, accountId)
    if (!config) return { skipped: 'ai_inactive' }

    // Anti-rebote: compare-and-swap sobre last_scan_at (sin fila no hay dónde guardarlo).
    if (priceSettings) {
      const prior = priceSettings.last_scan_at ?? null
      if (prior && Date.now() - new Date(prior).getTime() < SCAN_COOLDOWN_MS) {
        return { skipped: 'cooldown' }
      }
      let claim = db
        .from('ai_price_settings')
        .update({ last_scan_at: new Date().toISOString() })
        .eq('account_id', accountId)
      claim = prior ? claim.eq('last_scan_at', prior) : claim.is('last_scan_at', null)
      const { data: claimed, error: claimErr } = await claim.select('account_id')
      if (claimErr) throw claimErr
      if (!claimed || claimed.length === 0) return { skipped: 'cooldown' }
    }

    const [docsRes, productsRes] = await Promise.all([
      db.from('ai_knowledge_documents').select('id, title, content').eq('account_id', accountId),
      db.from('products').select('id, name, price').eq('account_id', accountId).eq('active', true),
    ])
    if (docsRes.error) throw docsRes.error
    if (productsRes.error) throw productsRes.error

    const sources: PriceSource[] = []
    if (config.systemPrompt?.trim()) {
      sources.push({ source: 'instructions', documentId: null, title: 'Instrucciones', text: config.systemPrompt })
    }
    for (const d of (docsRes.data ?? []) as Array<{ id: string; title: string; content: string | null }>) {
      if (d.content) sources.push({ source: 'knowledge', documentId: d.id, title: d.title, text: d.content })
    }
    const products = ((productsRes.data ?? []) as Array<{ id: string; name: string; price: number | string | null }>).map(
      (p) => ({ id: p.id, name: p.name, price: p.price == null || Number(p.price) === 0 ? null : Number(p.price) }),
    )

    const { mentions, totalTokens, truncated, partial } = await extractPriceMentions(
      config,
      sources,
      products.map((p) => p.name),
    )
    console.info('[prices] scan', { accountId, tokens: totalTokens })
    if (mentions === null) {
      console.error('[prices] scan: la extracción falló en todas las fuentes, no se modifica nada')
      return { error: 'scan_failed' }
    }

    const conflicts = findConflicts(products, mentions)

    const readRows = async (): Promise<Row[]> => {
      const { data, error } = await db
        .from('price_conflicts')
        .select('id, product_name, status, product_price, mentions')
        .eq('account_id', accountId)
        .in('status', ['open', 'ignored'])
      if (error) throw error
      return (data ?? []) as Row[]
    }

    const existing = await readRows()
    const openByKey = new Map<string, Row>()
    const ignoredByKey = new Map<string, Row>()
    for (const e of existing) {
      const key = normalizeProductName(e.product_name)
      if (e.status === 'open') openByKey.set(key, e)
      else ignoredByKey.set(key, e)
    }

    const seen = new Set<string>()
    let open = 0
    for (const c of conflicts) {
      const key = normalizeProductName(c.productName)
      seen.add(key)
      const row = {
        product_id: c.productId,
        product_name: c.productName,
        product_price: c.productPrice,
        mentions: c.mentions,
        updated_at: new Date().toISOString(),
      }
      const openRow = openByKey.get(key)
      if (openRow) {
        open++
        const { error } = await db.from('price_conflicts').update(row).eq('id', openRow.id)
        if (error) console.error('[prices] scan update', error)
        continue
      }
      const ignored = ignoredByKey.get(key)
      if (ignored) {
        // Ignorado: se respeta mientras precios y menciones no cambien.
        if (signature(ignored.product_price, ignored.mentions) === signature(c.productPrice, c.mentions)) continue
        open++
        const { error } = await db.from('price_conflicts').update({ ...row, status: 'open' }).eq('id', ignored.id)
        if (error) console.error('[prices] scan reopen', error)
        continue
      }
      open++
      const { error } = await db.from('price_conflicts').insert({ account_id: accountId, status: 'open', ...row })
      if (!error) continue
      if ((error as { code?: string }).code === '23505') {
        // Otro escaneo lo insertó a la vez: releer y actualizar.
        const found = (await readRows()).find(
          (e) => e.status === 'open' && normalizeProductName(e.product_name) === key,
        )
        if (found) {
          const { error: upErr } = await db.from('price_conflicts').update(row).eq('id', found.id)
          if (upErr) console.error('[prices] scan update after conflict', upErr)
        }
      } else {
        console.error('[prices] scan insert', error)
      }
    }

    // Con texto recortado (tope de 30 000 caracteres) o alguna fuente fallida el escaneo es
    // parcial: se actualiza lo detectado pero NO se resuelve nada (podría estar en la parte omitida).
    let resolved = 0
    if (!truncated && !partial) {
      for (const e of existing) {
        if (e.status !== 'open' || seen.has(normalizeProductName(e.product_name))) continue
        const { error } = await db
          .from('price_conflicts')
          .update({ status: 'resolved', updated_at: new Date().toISOString() })
          .eq('id', e.id)
        if (error) console.error('[prices] scan resolve', error)
        else resolved++
      }
    }
    return { open, resolved }
  } catch (err) {
    console.error('[prices] scan failed', err)
    return { error: 'scan_failed' }
  }
}
