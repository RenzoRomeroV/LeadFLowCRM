// "cuenta" and bare "pago" only count with payment context ("darse cuenta",
// "¿el pago es mensual?" are not requests to pay); "transferirme con un
// asesor" is not a money transfer.
const PAYMENT_INTENT_RE = new RegExp(
  [
    '\\b(yape|plin|qr)\\b',
    '\\bpag(ar|ue|o con|os con)\\b',
    '\\bcomo (le )?pago\\b',
    '\\b(hago|hice|realizo|realice|hacer|realizar|enviar|envie|mande) (el|un) pago\\b',
    '\\b(medios?|metodos?|formas?) de pago\\b',
    '\\babon(ar|o|e)\\b',
    '\\btransferencias?\\b',
    '\\bdeposit\\w*',
    '\\b(numero|nro|n°) de cuenta\\b',
    '\\bcuenta (bancaria|de ahorros|corriente|del? (bcp|bbva|interbank|scotiabank|banco|banbif|pichincha))\\b',
  ].join('|'),
)

/**
 * El mensaje del cliente suena a "quiero pagar / cómo pago": se usa para
 * decidir si un handoff del modelo es un cobro (y no cualquier otra duda).
 * Ignora mayúsculas y acentos.
 */
export function looksLikePaymentIntent(text: string): boolean {
  const normalized = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
  return PAYMENT_INTENT_RE.test(normalized)
}
