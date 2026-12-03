/**
 * POST /api/v1/comercial/public/project-lead  (unauthenticated, legacy URL)
 *
 * The URL every Solmit landing (Koda, Contixa, AI-Native, DataShield,
 * DevSecOps, Insurance AI, Outsourcing TI, solmitsac.net, /web) already
 * calls — it belonged to LeadFlow viejo's backend. Same payload and
 * handler as /api/public/leads-web/capture, so the landings need no
 * change and their leads land in CRM-Nuevo's Leads Web + project pipeline.
 */
import { POST as capturePost, OPTIONS as captureOptions } from '@/app/api/public/leads-web/capture/route'

export const maxDuration = 30

export async function POST(request: Request) {
  return capturePost(request)
}

export async function OPTIONS(request: Request) {
  return captureOptions(request)
}
