import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { voidPayment } from '@/lib/payments/void'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STATUS: Record<string, number> = { forbidden: 403, not_found: 404, not_confirmed: 400 }

/**
 * POST /api/payments/[id]/void (admin+)
 * Anula un pago confirmado. `payments` no tiene politicas de escritura para el
 * navegador: se escribe con service role y la autorizacion real vive en voidPayment.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId, accountId } = await requireRole('admin')
    const { id } = await params
    if (!UUID_RE.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const res = await voidPayment(supabaseAdmin(), { accountId, paymentId: id, actorUserId: userId })
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: STATUS[res.error] ?? 400 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
