import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { resolveConflict } from '@/lib/prices/resolve'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACTIONS = ['use_products', 'set_price', 'ignore'] as const
const STATUS: Record<string, number> = { not_found: 404, save_failed: 500 }

/** POST /api/ai/price-conflicts/[id] (admin+). Body: { action, price? }. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId, accountId } = await requireRole('admin')
    const { id } = await params
    if (!UUID_RE.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const body = (await request.json().catch(() => null)) as { action?: unknown; price?: unknown } | null
    const action = ACTIONS.find((a) => a === body?.action)
    if (!action) return NextResponse.json({ error: 'invalid_action' }, { status: 400 })
    const res = await resolveConflict(supabaseAdmin(), {
      accountId,
      conflictId: id,
      actorUserId: userId,
      action,
      price: typeof body?.price === 'number' ? body.price : undefined,
    })
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: STATUS[res.error] ?? 400 })
    return NextResponse.json({ ok: true, skipped: res.skipped })
  } catch (err) {
    return toErrorResponse(err)
  }
}
