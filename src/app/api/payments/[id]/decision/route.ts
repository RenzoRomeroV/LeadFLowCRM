import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { confirmPayment, markNotReceived } from '@/lib/payments/decide'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STATUS: Record<string, number> = {
  forbidden: 403,
  not_found: 404,
  not_in_review: 400,
  operation_repeated: 400,
  operation_seen: 409,
}

/**
 * POST /api/payments/[id]/decision (agent+; luego encargado o admin)
 * Body: { decision: 'confirm', amount, operationNumber, acknowledgeRepeated? } | { decision: 'not_received' }.
 * `payments` no tiene políticas de escritura para el navegador: se escribe con
 * service role, y la autorización real vive en confirmPayment/markNotReceived.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId, accountId } = await requireRole('agent')
    const { id } = await params
    if (!UUID_RE.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const db = supabaseAdmin()

    if (body?.decision === 'confirm') {
      const amount = Math.round(Number(body.amount) * 100) / 100
      if (!Number.isFinite(amount) || amount <= 0 || amount > 9999999999.99) {
        return NextResponse.json({ error: 'invalid_amount' }, { status: 400 })
      }
      const op = typeof body.operationNumber === 'string' ? body.operationNumber : null
      const res = await confirmPayment(db, {
        accountId,
        paymentId: id,
        actorUserId: userId,
        amount,
        operationNumber: op,
        acknowledgeRepeated: body.acknowledgeRepeated === true,
      })
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: STATUS[res.error] ?? 400 })
      return NextResponse.json({ ok: true })
    }
    if (body?.decision === 'not_received') {
      const res = await markNotReceived(db, { accountId, paymentId: id, actorUserId: userId })
      if (!res.ok) return NextResponse.json({ error: res.error }, { status: STATUS[res.error] ?? 400 })
      return NextResponse.json({ ok: true, final: res.final })
    }
    return NextResponse.json({ error: 'invalid_decision' }, { status: 400 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
