const DAY_MS = 24 * 60 * 60 * 1000

/** Un cobro esperando comprobante (o en revisión) más viejo que esto se considera abandonado. */
export const STALE_AWAITING_MS = 7 * DAY_MS

/** True si el último mensaje del cliente fue hace menos de 24 h (ventana de WhatsApp abierta). */
export function isWithinCustomerWindow(lastInboundAt: string | null, now: Date): boolean {
  if (!lastInboundAt) return false
  const t = new Date(lastInboundAt).getTime()
  if (Number.isNaN(t)) return false
  return now.getTime() - t < DAY_MS
}
