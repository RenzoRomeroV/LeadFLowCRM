import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { AiConfig } from '@/lib/ai/types'

vi.mock('@/lib/ai/generate', () => ({ generateReply: vi.fn() }))
import { generateReply } from '@/lib/ai/generate'
import { extractPriceMentions } from './extract'

const cfg = { provider: 'openai', model: 'm', apiKey: 'k', baseUrl: null } as AiConfig
const gen = vi.mocked(generateReply)
const reply = (text: string, totalTokens: number | null = null) => ({
  text,
  handoff: false,
  toolCall: null,
  usage: totalTokens == null ? null : { promptTokens: 1, completionTokens: 1, totalTokens },
})

beforeEach(() => {
  gen.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('extractPriceMentions', () => {
  it('scans per source, maps short tags back to source/document and drops excerpts not found literally', async () => {
    gen.mockResolvedValueOnce(
      reply('```json\n' + JSON.stringify({ mentions: [
        { product: 'Pollo', price: 12, source: 'S1', excerpt: 'Pollo a S/ 12' },
        { product: 'Chicha', price: 5, source: 'S1', excerpt: 'inventado 5' },
      ] }) + '\n```', 40),
    )
    gen.mockResolvedValueOnce(
      reply(JSON.stringify({ mentions: [{ product: 'Pollo', price: 10, source: 'S2', excerpt: 'Pollo cuesta 10' }] }), 37),
    )
    const r = await extractPriceMentions(cfg, [
      { source: 'instructions', documentId: null, title: 'Instrucciones', text: 'Vendemos Pollo a S/ 12.' },
      { source: 'knowledge', documentId: 'd1', title: 'Carta', text: 'Hoy el Pollo cuesta 10 soles' },
    ])
    expect(gen).toHaveBeenCalledTimes(2)
    expect(r.totalTokens).toBe(77)
    expect(r.partial).toBe(false)
    expect(r.mentions).toHaveLength(2)
    if (!r.mentions) throw new Error('null')
    expect(r.mentions[0]).toMatchObject({ source: 'instructions', documentId: null, price: 12 })
    expect(r.mentions[1]).toMatchObject({ source: 'knowledge', documentId: 'd1', price: 10 })
    // La IA nunca ve UUIDs.
    const user = gen.mock.calls[1][0].messages[0].content as string
    expect(user).toContain('S2')
    expect(user).not.toContain('d1')
  })
  it('keeps a mention whose source tag differs from the call, assigning it to the call source', async () => {
    gen.mockResolvedValueOnce(reply('{"mentions":[]}'))
    gen.mockResolvedValueOnce(
      reply(JSON.stringify({ mentions: [
        { product: 'Pollo', price: 10, source: 'S1', excerpt: 'Pollo cuesta 10' },
        { product: 'Chicha', price: 5, source: 'S1', excerpt: 'inventado 5' },
      ] })),
    )
    const r = await extractPriceMentions(cfg, [
      { source: 'instructions', documentId: null, title: 'I', text: 'nada' },
      { source: 'knowledge', documentId: 'd1', title: 'Carta', text: 'Hoy el Pollo cuesta 10 soles' },
    ])
    expect(r.mentions).toHaveLength(1)
    expect(r.mentions?.[0]).toMatchObject({ source: 'knowledge', documentId: 'd1', price: 10 })
  })
  it('requests a large output budget and a long timeout', async () => {
    gen.mockResolvedValue(reply('{"mentions":[]}'))
    await extractPriceMentions(cfg, [{ source: 'instructions', documentId: null, title: 'I', text: 'hola' }])
    expect(gen.mock.calls[0][0]).toMatchObject({ maxTokens: 4000, timeoutMs: 60_000 })
  })
  it('handles ~30 mentions in one source', async () => {
    const lines = Array.from({ length: 30 }, (_, i) => `Plato ${i} a S/ ${10 + i}`)
    gen.mockResolvedValue(
      reply(JSON.stringify({ mentions: lines.map((l, i) => ({ product: `Plato ${i}`, price: 10 + i, source: 'S1', excerpt: l })) })),
    )
    const r = await extractPriceMentions(cfg, [{ source: 'instructions', documentId: null, title: 'I', text: lines.join('\n') }])
    expect(r.mentions).toHaveLength(30)
  })
  it('drops excerpts over 80 chars', async () => {
    const long = 'x'.repeat(81)
    gen.mockResolvedValue(
      reply(JSON.stringify({ mentions: [{ product: 'Pollo', price: 12, source: 'S1', excerpt: long }] })),
    )
    const r = await extractPriceMentions(cfg, [{ source: 'instructions', documentId: null, title: 'I', text: long }])
    expect(r.mentions).toEqual([])
  })
  it('returns null mentions when every source is unreadable', async () => {
    gen.mockResolvedValue(reply('no json'))
    const r = await extractPriceMentions(cfg, [{ source: 'instructions', documentId: null, title: 'I', text: 'hola' }])
    expect(r.mentions).toBeNull()
  })
  it('marks the scan partial when one source fails but keeps the others', async () => {
    gen.mockRejectedValueOnce(new Error('boom'))
    gen.mockResolvedValueOnce(
      reply(JSON.stringify({ mentions: [{ product: 'Pollo', price: 10, source: 'S2', excerpt: 'Pollo 10' }] })),
    )
    const r = await extractPriceMentions(cfg, [
      { source: 'instructions', documentId: null, title: 'I', text: 'texto' },
      { source: 'knowledge', documentId: 'd1', title: 'K', text: 'Pollo 10' },
    ])
    expect(r.partial).toBe(true)
    expect(r.mentions).toHaveLength(1)
  })
  it('marks partial when one source is unparseable', async () => {
    gen.mockResolvedValueOnce(reply('basura'))
    gen.mockResolvedValueOnce(reply('{"mentions":[]}'))
    const r = await extractPriceMentions(cfg, [
      { source: 'instructions', documentId: null, title: 'I', text: 'texto' },
      { source: 'knowledge', documentId: 'd1', title: 'K', text: 'otro' },
    ])
    expect(r).toMatchObject({ partial: true, mentions: [] })
  })
  it('flags truncation and states the variant/offer exclusion rules in the prompt', async () => {
    gen.mockResolvedValue(reply('{"mentions":[]}'))
    const r = await extractPriceMentions(cfg, [{ source: 'instructions', documentId: null, title: 'I', text: 'a'.repeat(30001) }])
    expect(r.truncated).toBe(true)
    const sp = gen.mock.calls[0][0].systemPrompt
    expect(sp).toContain('ofertas o promociones vigentes con fecha')
    expect(sp).toContain('combos')
    expect(sp).toContain('variantes de tamaño o porción')
  })
  it('puts the active catalog names in the prompt', async () => {
    gen.mockResolvedValue(reply('{"mentions":[]}'))
    await extractPriceMentions(
      cfg,
      [{ source: 'instructions', documentId: null, title: 'I', text: 'hola' }],
      ['Pollo a la brasa entero', 'Chicha morada'],
    )
    const sp = gen.mock.calls[0][0].systemPrompt
    expect(sp).toContain('Pollo a la brasa entero')
    expect(sp).toContain('Chicha morada')
    expect(sp).toContain('EXACTAMENTE el nombre del catálogo')
  })
  it('caps the text at 30000 chars', async () => {
    gen.mockResolvedValue(reply('{"mentions":[]}'))
    await extractPriceMentions(cfg, [
      { source: 'instructions', documentId: null, title: 'I', text: '¤'.repeat(25000) },
      { source: 'knowledge', documentId: 'd1', title: 'K', text: '§'.repeat(25000) },
    ])
    const all = gen.mock.calls.map((c) => c[0].messages[0].content as string).join('')
    expect(all.split('¤').length - 1).toBe(25000)
    expect(all.split('§').length - 1).toBe(5000)
  })
})
