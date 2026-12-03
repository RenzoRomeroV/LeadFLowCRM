/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/ai/config', () => ({ loadEmbeddingsKey: vi.fn(async () => ({ key: null, corrupt: false })) }))
vi.mock('@/lib/ai/knowledge', () => ({ ingestDocument: vi.fn(async () => ({ keywordOnly: false })) }))
import { ingestDocument } from '@/lib/ai/knowledge'
import { replaceInExcerpt, resolveConflict } from './resolve'

describe('replaceInExcerpt', () => {
  it('replaces the price inside the exact excerpt', () => {
    const r = replaceInExcerpt('Hola. Pollo a 12 hoy. Adios', 'Pollo a 12 hoy', 12, 10)
    expect(r).toEqual({ ok: true, text: 'Hola. Pollo a 10 hoy. Adios' })
  })
  it('keeps the S/ style and decimals', () => {
    const r = replaceInExcerpt('Pollo S/ 12.50 ya', 'Pollo S/ 12.50', 12.5, 10)
    expect(r).toEqual({ ok: true, text: 'Pollo S/ 10.00 ya' })
    const c = replaceInExcerpt('Pollo S/12,50', 'S/12,50', 12.5, 10)
    expect(c).toEqual({ ok: true, text: 'Pollo S/10,00' })
  })
  it('refuses when the excerpt is missing or appears twice', () => {
    expect(replaceInExcerpt('abc 12', 'zzz 12', 12, 10)).toEqual({ ok: false, reason: 'excerpt_not_found' })
    expect(replaceInExcerpt('Pollo 12\nPollo 12', 'Pollo 12', 12, 10)).toEqual({ ok: false, reason: 'excerpt_ambiguous' })
  })
  it('refuses when the old price is not in the excerpt', () => {
    expect(replaceInExcerpt('Pollo 15', 'Pollo 15', 12, 10)).toEqual({ ok: false, reason: 'price_not_in_excerpt' })
  })
})

function fakeDb(tables: Record<string, any[]>, failUpdates: string[] = []) {
  const calls: Array<{ table: string; payload: any; filters: Record<string, any> }> = []
  const db = {
    calls,
    from(table: string) {
      const filters: Record<string, any> = {}
      const q: any = {
        select() { return q },
        eq(c: string, v: any) { filters[c] = v; return q },
        update(payload: any) { q._update = payload; return q },
        maybeSingle() {
          const row = (tables[table] ?? []).find((r) => Object.entries(filters).every(([k, v]) => r[k] === v)) ?? null
          return Promise.resolve({ data: row, error: null })
        },
        then(res: any) {
          if (q._update) calls.push({ table, payload: q._update, filters: { ...filters } })
          return Promise.resolve({ error: q._update && failUpdates.includes(table) ? { message: 'boom' } : null }).then(res)
        },
      }
      return q
    },
  }
  return db as any
}

const conflict = (over: any = {}) => ({
  id: 'c1', account_id: 'a1', product_id: 'p1', product_price: 10, status: 'open',
  mentions: [
    { source: 'instructions', document_id: null, price: 12, excerpt: 'Pollo a S/ 12' },
    { source: 'knowledge', document_id: 'd1', price: 15, excerpt: 'Pollo 15' },
  ],
  ...over,
})
const tables = () => ({
  price_conflicts: [conflict()],
  products: [{ account_id: 'a1', id: 'p1', price: 10 }],
  ai_configs: [{ account_id: 'a1', system_prompt: 'Vendemos Pollo a S/ 12 siempre' }],
  ai_knowledge_documents: [{ account_id: 'a1', id: 'd1', content: 'Carta: Pollo 15 y mas' }],
})
const base = { accountId: 'a1', conflictId: 'c1', actorUserId: 'u1' }

beforeEach(() => { vi.mocked(ingestDocument).mockClear(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('resolveConflict', () => {
  it('use_products rewrites instructions and re-indexes knowledge docs', async () => {
    const db = fakeDb(tables())
    const r = await resolveConflict(db, { ...base, action: 'use_products' })
    expect(r).toEqual({ ok: true, skipped: [] })
    expect(db.calls.find((c: any) => c.table === 'ai_configs').payload).toEqual({ system_prompt: 'Vendemos Pollo a S/ 10 siempre' })
    expect(db.calls.find((c: any) => c.table === 'ai_knowledge_documents').payload).toEqual({ content: 'Carta: Pollo 10 y mas' })
    expect(ingestDocument).toHaveBeenCalledWith(db, 'a1', { embeddingsApiKey: null }, 'd1', 'Carta: Pollo 10 y mas')
    expect(db.calls.find((c: any) => c.table === 'price_conflicts').payload).toEqual({ status: 'resolved', resolved_price: 10, resolved_by: 'u1' })
  })
  it('set_price also updates the product price', async () => {
    const db = fakeDb(tables())
    await resolveConflict(db, { ...base, action: 'set_price', price: 11 })
    const p = db.calls.find((c: any) => c.table === 'products')
    expect(p.payload).toEqual({ price: 11 })
    expect(p.filters).toEqual({ account_id: 'a1', id: 'p1' })
    expect(await resolveConflict(fakeDb(tables()), { ...base, action: 'set_price', price: 0 })).toEqual({ ok: false, error: 'invalid_price' })
  })
  it('reports skipped mentions without touching their text', async () => {
    const t = tables()
    t.ai_knowledge_documents[0].content = 'Carta cambiada'
    const db = fakeDb(t)
    const r = await resolveConflict(db, { ...base, action: 'use_products' })
    expect(r).toEqual({ ok: true, skipped: [{ source: 'knowledge', documentId: 'd1', reason: 'excerpt_not_found' }] })
    expect(db.calls.some((c: any) => c.table === 'ai_knowledge_documents')).toBe(false)
    expect(ingestDocument).not.toHaveBeenCalled()
  })
  it('keeps the conflict open, narrowed to the skipped mentions, when text skips remain', async () => {
    const t = tables()
    t.ai_knowledge_documents[0].content = 'Carta cambiada'
    const db = fakeDb(t)
    await resolveConflict(db, { ...base, action: 'use_products' })
    const upd = db.calls.filter((c: any) => c.table === 'price_conflicts')
    expect(upd).toHaveLength(1)
    expect(upd[0].payload).toEqual({
      mentions: [{ source: 'knowledge', document_id: 'd1', price: 15, excerpt: 'Pollo 15' }],
      product_price: 10,
    })
    expect(upd[0].payload).not.toHaveProperty('status')
  })
  it('uses the LIVE product price for use_products, not the scan snapshot', async () => {
    const t = tables()
    t.products[0].price = 11
    const db = fakeDb(t)
    await resolveConflict(db, { ...base, action: 'use_products' })
    expect(db.calls.find((c: any) => c.table === 'ai_configs').payload).toEqual({ system_prompt: 'Vendemos Pollo a S/ 11 siempre' })
    expect(db.calls.find((c: any) => c.table === 'price_conflicts').payload).toMatchObject({ resolved_price: 11 })
  })
  it('rejects prices over the shared cap', async () => {
    expect(await resolveConflict(fakeDb(tables()), { ...base, action: 'set_price', price: 10000000 })).toEqual({ ok: false, error: 'invalid_price' })
  })
  it('ignore only changes the status', async () => {
    const db = fakeDb(tables())
    const r = await resolveConflict(db, { ...base, action: 'ignore' })
    expect(r).toEqual({ ok: true, skipped: [] })
    expect(db.calls).toHaveLength(1)
    expect(db.calls[0].payload).toEqual({ status: 'ignored' })
  })
  it('scoped by account', async () => {
    const db = fakeDb(tables())
    expect(await resolveConflict(db, { ...base, accountId: 'other', action: 'ignore' })).toEqual({ ok: false, error: 'not_found' })
    expect(db.calls).toHaveLength(0)
  })
})

describe('replaceInExcerpt noise', () => {
  it('skips dates and picks the currency-marked price', () => {
    const r = replaceInExcerpt('el 12/05 Pollo S/ 12', 'el 12/05 Pollo S/ 12', 12, 10)
    expect(r).toEqual({ ok: true, text: 'el 12/05 Pollo S/ 10' })
  })
  it('skips percentages', () => {
    const r = replaceInExcerpt('12% de descuento, pollo a 12 soles', '12% de descuento, pollo a 12 soles', 12, 10)
    expect(r).toEqual({ ok: true, text: '12% de descuento, pollo a 10 soles' })
  })
  it('refuses tokens glued to letters', () => {
    expect(replaceInExcerpt('modelo A12', 'modelo A12', 12, 10)).toEqual({ ok: false, reason: 'price_not_in_excerpt' })
  })
  it('renders decimals for a fractional new price', () => {
    expect(replaceInExcerpt('S/ 12', 'S/ 12', 12, 10.5)).toEqual({ ok: true, text: 'S/ 10.50' })
  })
})

describe('resolveConflict failures', () => {
  it('does not resolve when saving instructions fails', async () => {
    const db = fakeDb(tables(), ['ai_configs'])
    expect(await resolveConflict(db, { ...base, action: 'use_products' })).toEqual({ ok: false, error: 'save_failed' })
    expect(db.calls.some((c: any) => c.table === 'price_conflicts')).toBe(false)
  })
  it('does not resolve when saving a document fails', async () => {
    const db = fakeDb(tables(), ['ai_knowledge_documents'])
    expect(await resolveConflict(db, { ...base, action: 'use_products' })).toEqual({ ok: false, error: 'save_failed' })
    expect(db.calls.some((c: any) => c.table === 'price_conflicts')).toBe(false)
  })
  it('reports reindex_failed but still resolves', async () => {
    vi.mocked(ingestDocument).mockRejectedValueOnce(new Error('x'))
    const db = fakeDb(tables())
    expect(await resolveConflict(db, { ...base, action: 'use_products' })).toEqual({
      ok: true,
      skipped: [{ source: 'knowledge', documentId: 'd1', reason: 'reindex_failed' }],
    })
  })
  it('keeps the conflict open (Revisa a mano) when no mention could be applied', async () => {
    const t = tables()
    t.ai_configs[0].system_prompt = 'otro'
    t.ai_knowledge_documents[0].content = 'otro'
    const db = fakeDb(t)
    expect(await resolveConflict(db, { ...base, action: 'use_products' })).toEqual({
      ok: true,
      skipped: [
        { source: 'instructions', documentId: null, reason: 'excerpt_not_found' },
        { source: 'knowledge', documentId: 'd1', reason: 'excerpt_not_found' },
      ],
    })
    const upd = db.calls.filter((c: any) => c.table === 'price_conflicts')
    expect(upd).toHaveLength(1)
    expect(upd[0].payload).toEqual({ mentions: t.price_conflicts[0].mentions, product_price: 10 })
    expect(upd[0].payload).not.toHaveProperty('status')
  })
  it('counts an erroring mention as unresolved and keeps the conflict open', async () => {
    const t = tables()
    t.price_conflicts[0].mentions = [{ source: 'instructions', document_id: null, price: 12, excerpt: 'Pollo a S/ 12' }]
    const db = fakeDb(t)
    const orig = db.from.bind(db)
    db.from = (table: string) => {
      if (table === 'ai_configs') throw new Error('kaboom')
      return orig(table)
    }
    expect(await resolveConflict(db, { ...base, action: 'use_products' })).toEqual({
      ok: true,
      skipped: [{ source: 'instructions', documentId: null, reason: 'error' }],
    })
    const upd = db.calls.filter((c: any) => c.table === 'price_conflicts')
    expect(upd[0].payload).toEqual({ mentions: t.price_conflicts[0].mentions, product_price: 10 })
  })
  it('fails when the final status update fails', async () => {
    expect(await resolveConflict(fakeDb(tables(), ['price_conflicts']), { ...base, action: 'use_products' })).toEqual({ ok: false, error: 'save_failed' })
  })
  it('fails when ignore update fails', async () => {
    expect(await resolveConflict(fakeDb(tables(), ['price_conflicts']), { ...base, action: 'ignore' })).toEqual({ ok: false, error: 'save_failed' })
  })
  it('fails when the product update fails and touches no text', async () => {
    const db = fakeDb(tables(), ['products'])
    expect(await resolveConflict(db, { ...base, action: 'set_price', price: 11 })).toEqual({ ok: false, error: 'save_failed' })
    expect(db.calls.some((c: any) => c.table === 'ai_configs')).toBe(false)
  })
  it('skips knowledge mentions without document id', async () => {
    const t = tables()
    t.price_conflicts[0].mentions = [
      { source: 'knowledge', document_id: null, price: 15, excerpt: 'Pollo 15' },
      { source: 'instructions', document_id: null, price: 12, excerpt: 'Pollo a S/ 12' },
    ]
    expect(await resolveConflict(fakeDb(t), { ...base, action: 'use_products' })).toEqual({
      ok: true,
      skipped: [{ source: 'knowledge', documentId: null, reason: 'source_not_found' }],
    })
  })
  it('chains several mentions in the same document', async () => {
    const t = tables()
    t.ai_knowledge_documents[0].content = 'Pollo 15 entero. Pollo 15,5 medio'
    t.price_conflicts[0].mentions = [
      { source: 'knowledge', document_id: 'd1', price: 15, excerpt: 'Pollo 15 entero' },
      { source: 'knowledge', document_id: 'd1', price: 15.5, excerpt: 'Pollo 15,5 medio' },
    ]
    const db = fakeDb(t)
    expect(await resolveConflict(db, { ...base, action: 'use_products' })).toEqual({ ok: true, skipped: [] })
    const docUpdates = db.calls.filter((c: any) => c.table === 'ai_knowledge_documents')
    expect(docUpdates).toHaveLength(1)
    expect(docUpdates[0].payload).toEqual({ content: 'Pollo 10 entero. Pollo 10,00 medio' })
  })
})
