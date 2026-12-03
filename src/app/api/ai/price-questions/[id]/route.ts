import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { answerPriceQuestion } from '@/lib/prices/question'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STATUS: Record<string, number> = {
  forbidden: 403,
  not_found: 404,
  not_pending: 409,
  invalid_price: 400,
}

/**
 * POST /api/ai/price-questions/[id] (agent+; luego encargado o admin)
 * Body: { price: number } | { takeOver: true }.
 * `price_questions` no tiene políticas de escritura para el navegador: se
 * escribe con service role y la autorización real vive en answerPriceQuestion.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId, accountId } = await requireRole('agent')
    const { id } = await params
    if (!UUID_RE.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const takeOver = body?.takeOver === true
    const price = typeof body?.price === 'number' ? body.price : undefined
    if (!takeOver && price === undefined) return NextResponse.json({ error: 'invalid_price' }, { status: 400 })

    const res = await answerPriceQuestion(supabaseAdmin(), {
      accountId,
      questionId: id,
      actorUserId: userId,
      price,
      takeOver,
    })
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: STATUS[res.error] ?? 400 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
