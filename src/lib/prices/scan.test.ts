/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeFakeDb } from './fake-db.test-utils'

vi.mock('@/lib/ai/config', () => ({ loadAiConfig: vi.fn() }))
vi.mock('./extract', () => ({ extractPriceMentions: vi.fn() }))
import { loadAiConfig } from '@/lib/ai/config'
import { extractPriceMentions } from './extract'
import { scanPriceConflicts } from './scan'

const load = vi.mocked(loadAiConfig)
const extract = vi.mocked(extractPriceMentions)

const CFG: any = { systemPrompt: 'Pollo a S/ 12' }
const SETTINGS = { account_id: 'acc', use_products: true, verify_prices: true, last_scan_at: null }
const ok = (mentions: any, extra: Record<string, unknown> = {}) => ({
  mentions,
  totalTokens: 50,
  truncated: false,
  partial: false,
  ...extra,
})

function dbWith(tables: Record<string, any[]>) {
  return makeFakeDb({ ai_price_settings: [{ ...SETTINGS }], ...tables }) as any
}
const conflictWrites = (db: any) => db.updates.filter((u: any) => u.table === 'price_conflicts')

beforeEach(() => {
  load.mockReset()
  extract.mockReset()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('scanPriceConflicts', () => {
  it('upserts open conflicts and resolves vanished ones', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([{ product: 'Pollo', price: 10, source: 'knowledge', documentId: 'd1', excerpt: 'Pollo 10' }]))
    const db = dbWith({
      ai_knowledge_documents: [{ account_id: 'acc', id: 'd1', title: 'Carta', content: 'Pollo 10' }],
      products: [
        { account_id: 'acc', active: true, id: 'p1', name: 'Pollo', price: 12 },
        { account_id: 'acc', active: true, id: 'p2', name: 'Chicha', price: 5 },
      ],
      price_conflicts: [
        { account_id: 'acc', id: 'c1', product_name: 'POLLO', status: 'open' },
        { account_id: 'acc', id: 'c2', product_name: 'Chicha', status: 'open' },
      ],
    })
    const r = await scanPriceConflicts(db, 'acc')
    expect(r).toEqual({ open: 1, resolved: 1 })
    const rows = db.tables.price_conflicts
    expect(rows.find((x: any) => x.id === 'c1')).toMatchObject({ product_id: 'p1', product_price: 12 })
    expect(rows.find((x: any) => x.id === 'c2')).toMatchObject({ status: 'resolved' })
  })
  it('passes the active catalog names to the extractor', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([]))
    const db = dbWith({
      ai_knowledge_documents: [],
      products: [{ account_id: 'acc', active: true, id: 'p1', name: 'Pollo', price: 12 }],
      price_conflicts: [],
    })
    await scanPriceConflicts(db, 'acc')
    expect(extract.mock.calls[0][2]).toEqual(['Pollo'])
  })
  it('reports ai_inactive only when AI is really inactive', async () => {
    load.mockResolvedValue(null)
    expect(await scanPriceConflicts(dbWith({}), 'acc')).toEqual({ skipped: 'ai_inactive' })
    expect(extract).not.toHaveBeenCalled()
  })
  it('never throws and reports scan_failed', async () => {
    load.mockRejectedValue(new Error('boom'))
    await expect(scanPriceConflicts(dbWith({}), 'acc')).resolves.toEqual({ error: 'scan_failed' })
  })
  it('does not write ai_usage_log', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([], { totalTokens: 9 }))
    const db = dbWith({ ai_knowledge_documents: [], products: [], price_conflicts: [] })
    await scanPriceConflicts(db, 'acc')
    expect(db.inserts.some((c: any) => c.table === 'ai_usage_log')).toBe(false)
    expect(console.info).toHaveBeenCalledWith('[prices] scan', { accountId: 'acc', tokens: 9 })
  })
  const baseDb = (rows: any[]) =>
    dbWith({
      ai_knowledge_documents: [{ account_id: 'acc', id: 'd1', title: 'Carta', content: 'Pollo 10' }],
      products: [{ account_id: 'acc', active: true, id: 'p1', name: 'Pollo', price: 12 }],
      price_conflicts: rows.map((r) => ({ account_id: 'acc', ...r })),
    })
  const mention = { product: 'Pollo', price: 10, source: 'knowledge' as const, documentId: 'd1', excerpt: 'Pollo 10' }
  const ignoredRow = (price: number) => ({
    id: 'i1', product_name: 'Pollo', status: 'ignored', product_price: 12,
    mentions: [{ source: 'knowledge', document_id: 'd1', price, excerpt: 'x' }],
  })

  it('keeps an ignored conflict ignored while unchanged', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([mention]))
    const db = baseDb([ignoredRow(10)])
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ open: 0, resolved: 0 })
    expect(conflictWrites(db)).toEqual([])
    expect(db.inserts).toEqual([])
  })
  it('re-opens an ignored conflict when prices changed', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([mention]))
    const db = baseDb([ignoredRow(9)])
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ open: 1, resolved: 0 })
    expect(db.tables.price_conflicts[0]).toMatchObject({ status: 'open' })
  })
  it('malformed extraction resolves nothing and reports scan_failed', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok(null, { partial: true }))
    const db = baseDb([{ id: 'c1', product_name: 'Pollo', status: 'open', product_price: 12, mentions: [] }])
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ error: 'scan_failed' })
    expect(conflictWrites(db)).toEqual([])
  })
  it('does not resolve anything when the text was truncated', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([], { truncated: true }))
    const db = baseDb([{ id: 'c1', product_name: 'Pollo', status: 'open', product_price: 12, mentions: [] }])
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ open: 0, resolved: 0 })
    expect(conflictWrites(db)).toEqual([])
  })
  it('applies upserts but resolves nothing when a source failed (partial)', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([mention], { partial: true }))
    const db = baseDb([
      { id: 'c1', product_name: 'Pollo', status: 'open', product_price: 12, mentions: [] },
      { id: 'c2', product_name: 'Chicha', status: 'open', product_price: 5, mentions: [] },
    ])
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ open: 1, resolved: 0 })
    expect(db.tables.price_conflicts.find((x: any) => x.id === 'c1').mentions).toHaveLength(1)
    expect(db.tables.price_conflicts.find((x: any) => x.id === 'c2').status).toBe('open')
  })
})

describe('scanPriceConflicts gate and cooldown', () => {
  it('skips with not_enabled when neither prices nor payments are on', async () => {
    const db = makeFakeDb({ ai_price_settings: [{ account_id: 'acc', use_products: false, verify_prices: false }] }) as any
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ skipped: 'not_enabled' })
    expect(load).not.toHaveBeenCalled()
  })
  it('skips with not_enabled when there is no settings row and payments are off', async () => {
    expect(await scanPriceConflicts(makeFakeDb({}) as any, 'acc')).toEqual({ skipped: 'not_enabled' })
  })
  it('runs when only payments are enabled (no settings row)', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([]))
    const db = makeFakeDb({
      payment_settings: [{ account_id: 'acc', enabled: true }],
      ai_knowledge_documents: [],
      products: [],
      price_conflicts: [],
    }) as any
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ open: 0, resolved: 0 })
  })
  it('skips with cooldown when the last scan was under 60 s ago', async () => {
    load.mockResolvedValue(CFG)
    const db = makeFakeDb({
      ai_price_settings: [{ ...SETTINGS, last_scan_at: new Date(Date.now() - 10_000).toISOString() }],
    }) as any
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ skipped: 'cooldown' })
    expect(extract).not.toHaveBeenCalled()
  })
  it('stamps last_scan_at at scan start and a second immediate scan is skipped', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([]))
    const db = dbWith({ ai_knowledge_documents: [], products: [], price_conflicts: [] })
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ open: 0, resolved: 0 })
    expect(db.tables.ai_price_settings[0].last_scan_at).toEqual(expect.any(String))
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ skipped: 'cooldown' })
    expect(extract).toHaveBeenCalledTimes(1)
  })
  it('scans again once the cooldown passed', async () => {
    load.mockResolvedValue(CFG)
    extract.mockResolvedValue(ok([]))
    const db = makeFakeDb({
      ai_price_settings: [{ ...SETTINGS, last_scan_at: new Date(Date.now() - 120_000).toISOString() }],
      ai_knowledge_documents: [],
      products: [],
      price_conflicts: [],
    }) as any
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ open: 0, resolved: 0 })
  })
  it('loses the race when the conditional update matches nothing', async () => {
    load.mockResolvedValue(CFG)
    const db = dbWith({ ai_knowledge_documents: [], products: [], price_conflicts: [] })
    // Otro escaneo cambia last_scan_at justo después de leer la fila.
    const realFrom = db.from.bind(db)
    let reads = 0
    db.from = (table: string) => {
      const q = realFrom(table)
      if (table === 'ai_price_settings' && ++reads === 2) {
        db.tables.ai_price_settings[0].last_scan_at = new Date().toISOString()
      }
      return q
    }
    expect(await scanPriceConflicts(db, 'acc')).toEqual({ skipped: 'cooldown' })
    expect(extract).not.toHaveBeenCalled()
  })
})
