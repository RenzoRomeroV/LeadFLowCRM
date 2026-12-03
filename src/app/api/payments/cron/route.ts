import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { sweepFollowups } from '@/lib/payments/followup'
import { sweepPayments } from '@/lib/payments/sweep'
import { sweepPriceQuestions } from '@/lib/prices/sweep'

/**
 * Revisa los pagos en revisión vencidos (re-pregunta o escala al respaldo) y
 * traspasa las dudas de precio sin respuesta y da seguimiento a los cobros sin comprobante.
 * Mismo secreto y header que /api/flows/cron. Llamar cada 1–5 minutos.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (suppliedBuf.length !== expectedBuf.length || !timingSafeEqual(suppliedBuf, expectedBuf)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const db = supabaseAdmin()
  const now = new Date()
  const result = await sweepPayments(db, now)
  const prices = await sweepPriceQuestions(db, now)
  const followups = await sweepFollowups(db, now)
  return NextResponse.json({ ...result, prices, followups })
}
