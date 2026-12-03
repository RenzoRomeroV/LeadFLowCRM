/**
 * GET /api/v1/comercial/public/whatsapp-number  (unauthenticated, legacy URL)
 *
 * LeadFlow viejo's URL that the landings read their "WhatsApp" button
 * number from; served by the same handler as
 * /api/public/leads-web/whatsapp-number.
 */
import { GET as numberGet, OPTIONS as numberOptions } from '@/app/api/public/leads-web/whatsapp-number/route'

export async function GET(request: Request) {
  return numberGet(request)
}

export async function OPTIONS(request: Request) {
  return numberOptions(request)
}
