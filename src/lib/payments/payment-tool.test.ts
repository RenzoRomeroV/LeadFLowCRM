import { describe, it, expect } from 'vitest'
import { parsePaymentToolArgs, SEND_PAYMENT_METHODS_TOOL } from './payment-tool'

describe('parsePaymentToolArgs', () => {
  it('has the expected tool name', () => {
    expect(SEND_PAYMENT_METHODS_TOOL.name).toBe('send_payment_methods')
  })

  it('parses amount, concept and method', () => {
    expect(parsePaymentToolArgs({ amount: 150, concept: ' Corte ', method: 'yape' })).toEqual({
      amount: 150,
      concept: 'Corte',
      method: 'yape',
    })
  })

  it('drops non-positive or absurd amounts and unknown methods', () => {
    expect(parsePaymentToolArgs({ amount: 0, method: 'paypal' })).toEqual({ amount: null, concept: null, method: null })
    expect(parsePaymentToolArgs({ amount: -5 }).amount).toBeNull()
    expect(parsePaymentToolArgs({ amount: 100001 }).amount).toBeNull()
    expect(parsePaymentToolArgs({ amount: 'abc' }).amount).toBeNull()
  })
})
