import type { PriceMention } from '@/types'

/** Tope de un precio aceptado (compartido por resolver y responder dudas). */
export const MAX_PRICE = 9999999.99

export interface RawMention {
  product: string
  price: number
  source: 'instructions' | 'knowledge'
  documentId: string | null
  excerpt: string
}

export interface PriceConflictCandidate {
  productId: string | null
  productName: string
  productPrice: number | null
  mentions: PriceMention[]
}

const TOLERANCE = 0.005

export function normalizeProductName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Agrupa por nombre normalizado exacto; conflicto = precios distintos en el grupo. */
export function findConflicts(
  products: Array<{ id: string; name: string; price: number | null }>,
  mentions: RawMention[],
): PriceConflictCandidate[] {
  const groups = new Map<string, {
    productId: string | null
    name: string
    productPrice: number | null
    mentions: PriceMention[]
    prices: number[]
  }>()
  const get = (key: string, name: string) => {
    let g = groups.get(key)
    if (!g) {
      g = { productId: null, name, productPrice: null, mentions: [], prices: [] }
      groups.set(key, g)
    }
    return g
  }
  for (const p of products) {
    const key = normalizeProductName(p.name)
    if (!key) continue
    const g = get(key, p.name)
    if (g.productId === null) {
      g.productId = p.id
      g.name = p.name
      g.productPrice = p.price
    }
    if (p.price != null) g.prices.push(p.price)
  }
  for (const mt of mentions) {
    const key = normalizeProductName(mt.product)
    if (!key || !Number.isFinite(mt.price)) continue
    const g = get(key, mt.product)
    g.mentions.push({ source: mt.source, document_id: mt.documentId, price: mt.price, excerpt: mt.excerpt })
    g.prices.push(mt.price)
  }
  const out: PriceConflictCandidate[] = []
  for (const g of groups.values()) {
    if (g.prices.length < 2) continue
    const min = Math.min(...g.prices)
    const max = Math.max(...g.prices)
    if (max - min <= TOLERANCE) continue
    out.push({ productId: g.productId, productName: g.name, productPrice: g.productPrice, mentions: g.mentions })
  }
  return out
}
