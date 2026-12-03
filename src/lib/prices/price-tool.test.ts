import { describe, it, expect } from 'vitest'
import { CONFIRM_PRICE_TOOL, CONFIRM_PRICE_TOOL_NAME, conceptMentionsConflictedProduct, parseConfirmPriceArgs } from './price-tool'

describe('confirm_price tool', () => {
  it('requires the product', () => {
    expect(CONFIRM_PRICE_TOOL.name).toBe('confirm_price')
    expect(CONFIRM_PRICE_TOOL_NAME).toBe('confirm_price')
    expect(CONFIRM_PRICE_TOOL.parameters.required).toEqual(['product'])
  })
  it('parses a trimmed product', () => {
    expect(parseConfirmPriceArgs({ product: '  Corte  ' })).toEqual({ product: 'Corte' })
  })
  it('rejects missing or non-string products', () => {
    expect(parseConfirmPriceArgs({})).toBeNull()
    expect(parseConfirmPriceArgs({ product: 3 })).toBeNull()
    expect(parseConfirmPriceArgs({ product: '   ' })).toBeNull()
  })
  it('caps very long names', () => {
    expect(parseConfirmPriceArgs({ product: 'a'.repeat(500) })?.product.length).toBe(200)
  })
})

describe('conceptMentionsConflictedProduct', () => {
  it('matches equal or containing concepts, accent/case-insensitive', () => {
    expect(conceptMentionsConflictedProduct('Corte', ['corte'])).toBe(true)
    expect(conceptMentionsConflictedProduct('Pago de Corte de cabello', ['Corte'])).toBe(true)
    expect(conceptMentionsConflictedProduct('Tinte', ['Corte'])).toBe(false)
    expect(conceptMentionsConflictedProduct(null, ['Corte'])).toBe(false)
    expect(conceptMentionsConflictedProduct('Corte', [])).toBe(false)
  })
})
