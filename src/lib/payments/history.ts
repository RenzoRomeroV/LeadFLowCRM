import type { Payment } from '@/types'

/** Mas reciente primero (no muta la lista). */
export function sortPaymentsForHistory<T extends Pick<Payment, 'created_at'>>(payments: T[]): T[] {
  return [...payments].sort((a, b) => b.created_at.localeCompare(a.created_at))
}

/** Solo un pago confirmado se anula, y solo lo hace un admin. */
export function canVoid(payment: Pick<Payment, 'status'>, isAdmin: boolean): boolean {
  return isAdmin && payment.status === 'confirmed'
}

/** Quien y cuando: la anulacion gana sobre la confirmacion. */
export function historyActor(
  p: Pick<Payment, 'status' | 'confirmed_by' | 'confirmed_at' | 'voided_by' | 'voided_at'>,
): { kind: 'voided' | 'confirmed'; userId: string | null; at: string } | null {
  if (p.status === 'voided' && p.voided_at) return { kind: 'voided', userId: p.voided_by, at: p.voided_at }
  if (p.confirmed_at) return { kind: 'confirmed', userId: p.confirmed_by, at: p.confirmed_at }
  return null
}

/** Monto confirmado; si aun no hay, el esperado. */
export function historyAmount(p: Pick<Payment, 'amount' | 'expected_amount'>): number | null {
  return p.amount ?? p.expected_amount ?? null
}

export type VoidErrorKey = 'voidNotConfirmed' | 'voidForbidden' | 'voidNotFound' | 'voidFailed'

/** Mensaje (clave i18n) y si conviene recargar la lista segun el error de la ruta de anular. */
export function voidErrorInfo(error: unknown): { key: VoidErrorKey; refresh: boolean } {
  switch (error) {
    case 'not_confirmed':
      return { key: 'voidNotConfirmed', refresh: true }
    case 'not_found':
      return { key: 'voidNotFound', refresh: true }
    case 'forbidden':
      return { key: 'voidForbidden', refresh: false }
    default:
      return { key: 'voidFailed', refresh: false }
  }
}
