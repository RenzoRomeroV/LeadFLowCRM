import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { validatePaymentMethod } from '@/lib/payments/validate-settings'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * POST /api/payments/methods (admin+)
 * Crea o actualiza un método. Sin `id`, se actualiza el método del mismo tipo
 * (Yape/Plin) si ya existe; si no, se crea. `qr_image_path` (opcional) debe
 * salir de /api/payments/qr para esta cuenta; `null` lo quita.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const body = await request.json().catch(() => null)
    const parsed = validatePaymentMethod(body)
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const raw = body as Record<string, unknown>

    const row: Record<string, unknown> = { ...parsed.value, updated_at: new Date().toISOString() }

    const rawQr = raw.qr_image_path
    if (rawQr === null) {
      row.qr_image_path = null
    } else if (typeof rawQr === 'string') {
      const prefix = `account-${accountId}/payment-qr/`
      if (!rawQr.startsWith(prefix) || rawQr.includes('..')) {
        return NextResponse.json({ error: 'La imagen del QR no es válida.' }, { status: 400 })
      }
      row.qr_image_path = rawQr
    }

    let id: string | null = null
    if (typeof raw.id === 'string' && raw.id) {
      if (!UUID_RE.test(raw.id)) return NextResponse.json({ error: 'Identificador no válido.' }, { status: 400 })
      id = raw.id
    } else {
      const { data: existing } = await supabase
        .from('payment_methods')
        .select('id')
        .eq('account_id', accountId)
        .eq('kind', parsed.value.kind)
        .order('position', { ascending: true })
        .limit(1)
        .maybeSingle()
      id = existing?.id ?? null
    }

    if (id) {
      const { data, error } = await supabase
        .from('payment_methods')
        .update(row)
        .eq('id', id)
        .eq('account_id', accountId)
        .select('*')
        .maybeSingle()
      if (error) {
        console.error('[payments/methods POST update]', error)
        return NextResponse.json({ error: 'No se pudo guardar el método de pago.' }, { status: 500 })
      }
      if (!data) return NextResponse.json({ error: 'Método de pago no encontrado.' }, { status: 404 })
      return NextResponse.json({ method: data })
    }

    const { data, error } = await supabase
      .from('payment_methods')
      .insert({ ...row, account_id: accountId, position: parsed.value.kind === 'yape' ? 0 : 1 })
      .select('*')
      .single()
    if (error) {
      console.error('[payments/methods POST insert]', error)
      return NextResponse.json({ error: 'No se pudo guardar el método de pago.' }, { status: 500 })
    }
    return NextResponse.json({ method: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE /api/payments/methods?id=<uuid> (admin+) */
export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const id = new URL(request.url).searchParams.get('id') ?? ''
    if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Identificador no válido.' }, { status: 400 })

    const { error } = await supabase
      .from('payment_methods')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) {
      console.error('[payments/methods DELETE]', error)
      return NextResponse.json({ error: 'No se pudo eliminar el método de pago.' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
