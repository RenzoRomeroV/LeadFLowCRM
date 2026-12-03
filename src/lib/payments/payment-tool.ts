import type { ToolDefinition } from '@/lib/ai/types'
import type { PaymentMethodKind } from '@/types'

export const SEND_PAYMENT_METHODS_TOOL_NAME = 'send_payment_methods'

const MAX_AMOUNT = 100_000

export const SEND_PAYMENT_METHODS_TOOL: ToolDefinition = {
  name: SEND_PAYMENT_METHODS_TOOL_NAME,
  description:
    'Send the customer the business payment methods (Yape / Plin QR and instructions). Call it when the customer asks ' +
    'how to pay or asks for Yape/Plin. It does NOT register or confirm any payment: the team confirms payments.',
  parameters: {
    type: 'object',
    properties: {
      amount: { type: 'number', description: 'Amount to pay, if known from the conversation or the official prices.' },
      concept: { type: 'string', description: 'Short concept of the payment, if known.' },
      method: { type: 'string', enum: ['yape', 'plin'], description: 'Only if the customer asked for one method.' },
    },
    required: [],
  },
}

export function parsePaymentToolArgs(raw: Record<string, unknown>): {
  amount: number | null
  concept: string | null
  method: PaymentMethodKind | null
} {
  const n = typeof raw.amount === 'number' ? raw.amount : NaN
  const amount = Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT ? n : null
  const concept = typeof raw.concept === 'string' && raw.concept.trim() ? raw.concept.trim().slice(0, 200) : null
  const method = raw.method === 'yape' || raw.method === 'plin' ? raw.method : null
  return { amount, concept, method }
}
