import { describe, it, expect } from 'vitest'
import { findConflicts, normalizeProductName } from './compare'

const m = (product: string, price: number, source: 'instructions' | 'knowledge' = 'instructions', documentId: string | null = null) => ({
  product, price, source, documentId, excerpt: `${product} ${price}`,
})

describe('normalizeProductName', () => {
  it('strips accents, case, punctuation and extra spaces', () => {
    expect(normalizeProductName('  Pollo  A la Brasa! ')).toBe('pollo a la brasa')
    expect(normalizeProductName('Ají')).toBe('aji')
  })
})

describe('findConflicts', () => {
  it('flags the same product with different prices across sources', () => {
    const r = findConflicts(
      [{ id: 'p1', name: 'Pollo', price: 12 }],
      [m('Pollo', 12.5), m('pollo', 10, 'knowledge', 'd1')],
    )
    expect(r).toHaveLength(1)
    expect(r[0].productId).toBe('p1')
    expect(r[0].productPrice).toBe(12)
    expect(r[0].mentions).toHaveLength(2)
    expect(r[0].mentions[1]).toMatchObject({ source: 'knowledge', document_id: 'd1', price: 10 })
  })
  it('does not flag different variants', () => {
    expect(findConflicts(
      [{ id: 'p1', name: 'Pollo entero', price: 40 }],
      [m('1/4 de pollo', 12)],
    )).toEqual([])
  })
  it('no conflict when all agree', () => {
    expect(findConflicts([{ id: 'p1', name: 'Pollo', price: 12 }], [m('Pollo', 12), m('POLLO', 12.004)])).toEqual([])
  })
  it('a mention without a product still conflicts with another mention', () => {
    const r = findConflicts([], [m('Chicha', 5), m('Chicha', 6, 'knowledge', 'd2')])
    expect(r).toHaveLength(1)
    expect(r[0].productId).toBeNull()
    expect(r[0].productPrice).toBeNull()
  })
})
