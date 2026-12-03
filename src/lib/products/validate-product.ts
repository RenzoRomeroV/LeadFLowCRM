import { CURRENCIES } from '@/lib/currency'

export interface ValidateProductInput {
  name: string
  price?: number | null
  currency?: string
}

export type ValidateProductResult = { valid: true } | { valid: false; error: string }

export function validateProduct(input: ValidateProductInput): ValidateProductResult {
  if (!input.name.trim()) {
    return { valid: false, error: 'nameRequired' }
  }
  if (input.price != null && input.price < 0) {
    return { valid: false, error: 'pricePositive' }
  }
  if (input.currency && !CURRENCIES.some((c) => c.code === input.currency)) {
    return { valid: false, error: 'currencyUnknown' }
  }
  return { valid: true }
}
