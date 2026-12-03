import { HANDOFF_SENTINEL } from '@/lib/ai/defaults'
import type { Payment, PaymentMethod, PaymentSettings } from '@/types'
import { STALE_AWAITING_MS } from './window'
import { normalizeProductName } from '@/lib/prices/compare'

const CURRENCY_SYMBOL: Record<string, string> = { PEN: 'S/', USD: '$' }

function money(amount: number, currency = 'PEN'): string {
  return `${CURRENCY_SYMBOL[currency] ?? currency} ${amount.toFixed(2)}`
}

/** "S/ 150" (sin decimales si es entero), para frases al cliente. */
function shortMoney(amount: number): string {
  return `S/ ${Number.isInteger(amount) ? amount : amount.toFixed(2)}`
}

/** Lista de productos activos como precios oficiales para el bot. */
export function productsPromptText(
  products: Array<{ name: string; price: number | null; currency: string; description?: string | null }>,
  /** Productos con precio en conflicto: se listan SIN precio. */
  conflictNames: string[] = [],
): string | undefined {
  if (!products || products.length === 0) return undefined
  const conflicted = new Set(conflictNames.map(normalizeProductName))
  const lines = products.map((p) => {
    const isConflicted = conflicted.has(normalizeProductName(p.name))
    const price = isConflicted
      ? ': precio por confirmar (llama a confirm_price)'
      : p.price != null ? `: ${money(Number(p.price), p.currency)} (${p.currency})` : ''
    // La descripción de un producto en conflicto podría repetir el precio dudoso.
    const desc = !isConflicted && p.description && p.description.trim() ? ` — ${p.description.trim()}` : ''
    return `- ${p.name}${price}${desc}`
  })
  return (
    'Productos y servicios del negocio. Estos son los precios oficiales: úsalos al cotizar y nunca inventes otros.\n' +
    lines.join('\n')
  )
}

/** Single predicate shared by the prompt and the tool gating. */
export function canBotSendMethods(
  settings: (Pick<PaymentSettings, 'enabled' | 'bot_sends_methods'> & { methods: unknown[] }) | null,
): boolean {
  return !!settings && settings.enabled === true && settings.bot_sends_methods === true && settings.methods.length > 0
}

/** Returns the payment only if recent enough to mention in the prompt. */
export function relevantPaymentForPrompt<
  T extends { status: string; updated_at?: string | null; decided_at?: string | null },
>(payment: T | null, now: Date = new Date()): T | null {
  if (!payment) return null
  const ts = (v?: string | null) => (v ? new Date(v).getTime() : NaN)
  let limit: number
  let at: number
  if (payment.status === 'awaiting_voucher' || payment.status === 'in_review') {
    limit = STALE_AWAITING_MS
    at = ts(payment.updated_at)
  } else if (payment.status === 'confirmed' || payment.status === 'not_received') {
    limit = 72 * 3_600_000
    at = ts(payment.decided_at)
    if (Number.isNaN(at)) at = ts(payment.updated_at)
  } else return null
  if (Number.isNaN(at) || now.getTime() - at > limit) return null
  return payment
}

const KIND_LABEL = { yape: 'Yape', plin: 'Plin' } as const

function statusLine(
  payment: Pick<Payment, 'status' | 'amount' | 'expected_amount' | 'method_kind'>,
): string | undefined {
  const amount = payment.amount ?? payment.expected_amount
  const amountPart = amount != null ? ` de ${shortMoney(Number(amount))}` : ''
  const methodPart = payment.method_kind ? ` por ${KIND_LABEL[payment.method_kind]}` : ''
  switch (payment.status) {
    case 'awaiting_voucher':
      return 'Ya se enviaron los métodos de pago; el cliente debe mandar la captura del comprobante.'
    case 'in_review':
      return 'Hay un pago en revisión: dile que el equipo lo está validando.'
    case 'confirmed':
      return `El pago${amountPart}${methodPart} fue confirmado por el equipo.`
    case 'not_received':
      return 'El equipo revisó y aún no recibe el pago: pídele que revise su app o envíe la captura del movimiento.'
    default:
      return undefined
  }
}

/** Instrucciones de cobro para el prompt. `undefined` si cobros está apagado. */
export function paymentsPromptText(args: {
  settings: (PaymentSettings & { methods: PaymentMethod[] }) | null
  currentPayment: Pick<Payment, 'status' | 'amount' | 'expected_amount' | 'method_kind'> | null
}): string | undefined {
  const { settings, currentPayment } = args
  if (!settings || !settings.enabled) return undefined

  const parts: string[] = []
  if (canBotSendMethods(settings)) {
    parts.push(
      'Cuando el cliente pregunte cómo pagar o pida Yape/Plin, llama a la herramienta send_payment_methods con el monto y concepto si los sabes. ' +
        'Nunca digas que un pago fue recibido: lo confirma el equipo.',
    )
  } else {
    parts.push(
      `Si el cliente pregunta cómo pagar, responde solo con ${HANDOFF_SENTINEL}. ` +
        'Nunca digas que un pago fue recibido: lo confirma el equipo.',
    )
  }
  const line = currentPayment ? statusLine(currentPayment) : undefined
  if (line) parts.push(line)
  return parts.join('\n')
}
