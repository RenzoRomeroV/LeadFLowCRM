import { describe, expect, it } from 'vitest'
import { validateProduct } from './validate-product'
import { CURRENCIES } from '@/lib/currency'

describe('validateProduct', () => {
  it('accepts a name-only product (price and currency are optional)', () => {
    expect(validateProduct({ name: 'Combo familiar' })).toEqual({ valid: true })
  })

  it('rejects an empty or whitespace-only name', () => {
    expect(validateProduct({ name: '   ' })).toEqual({ valid: false, error: 'nameRequired' })
  })

  it('rejects a negative price', () => {
    expect(validateProduct({ name: 'X', price: -5 })).toEqual({ valid: false, error: 'pricePositive' })
  })

  it('accepts a zero price (free item / loss leader)', () => {
    expect(validateProduct({ name: 'X', price: 0 })).toEqual({ valid: true })
  })

  it('rejects a currency code not in CURRENCIES', () => {
    expect(validateProduct({ name: 'X', currency: 'ZZZ' })).toEqual({ valid: false, error: 'currencyUnknown' })
  })

  it('accepts every currency CURRENCIES offers, including PEN', () => {
    for (const c of CURRENCIES) {
      expect(validateProduct({ name: 'X', currency: c.code })).toEqual({ valid: true })
    }
  })
})
