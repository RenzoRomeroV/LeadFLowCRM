import type { ToolDefinition } from '@/lib/ai/types'
import { normalizeProductName } from './compare'

export const CONFIRM_PRICE_TOOL_NAME = 'confirm_price'

export const CONFIRM_PRICE_TOOL: ToolDefinition = {
  name: CONFIRM_PRICE_TOOL_NAME,
  description:
    'Ask the team to confirm the current price of a product marked "precio por confirmar" or listed under "Precios por confirmar". ' +
    'Call it when the customer asks the price of one of those products. Never state that price yourself: ' +
    'the customer is told you will confirm it and a team member answers.',
  parameters: {
    type: 'object',
    properties: {
      product: { type: 'string', description: 'Name of the product, exactly as listed under "Precios por confirmar".' },
    },
    required: ['product'],
  },
}

export function parseConfirmPriceArgs(raw: Record<string, unknown>): { product: string } | null {
  if (typeof raw.product !== 'string') return null
  const product = raw.product.trim().slice(0, 200)
  return product ? { product } : null
}

/**
 * True when a payment concept names a product whose price is in conflict
 * (equal to it or containing it), so the amount must not be sent with the
 * payment methods. Errs on the side of dropping the amount.
 */
export function conceptMentionsConflictedProduct(concept: string | null, conflictNames: string[]): boolean {
  const c = normalizeProductName(concept ?? '')
  if (!c) return false
  return conflictNames.some((name) => {
    const n = normalizeProductName(name)
    return !!n && (c.includes(n) || (c.length >= 3 && n.includes(c)))
  })
}
