import { describe, it, expect } from 'vitest'
import { looksLikePaymentIntent } from './intent'

describe('looksLikePaymentIntent', () => {
  it.each([
    'Quiero pagar con Yape',
    'cual es el número de cuenta?',
    'pásame tu cuenta bancaria',
    'tienes cuenta del BCP?',
    'Cómo pago?',
    'como pago el servicio',
    'te hago la transferencia ahora',
    'Mándame el QR',
    'hago el depósito hoy',
    'ya hice el pago',
    'ya pagué',
    'qué medios de pago aceptan?',
    'cuál es la forma de pago',
    'puedo abonar mañana?',
    'pago con tarjeta?',
    'PLIN',
  ])('detects "%s"', (text) => {
    expect(looksLikePaymentIntent(text)).toBe(true)
  })

  it.each([
    'Hola, buenas tardes',
    'Quiero hablar con una persona',
    'Tienen horario el sábado?',
    // "cuenta" / "pago" without payment context are not a payment request.
    'me di cuenta que no llegó mi pedido',
    'ten en cuenta que vivo lejos',
    'tengo un problema con mi cuenta',
    '¿el pago es mensual?',
    // "transferir" as "pass me to someone" is not a money transfer.
    'puedes transferirme con un asesor?',
    '',
  ])('ignores "%s"', (text) => {
    expect(looksLikePaymentIntent(text)).toBe(false)
  })
})
