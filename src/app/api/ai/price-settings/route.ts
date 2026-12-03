import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import type { PriceSettings } from '@/types'

/**
 * GET /api/ai/price-settings
 * Cualquier miembro lee la configuración de precios (sin fila = todo apagado).
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { data, error } = await supabase
      .from('ai_price_settings')
      .select('*')
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) {
      console.error('[prices/settings GET]', error)
      return NextResponse.json({ error: 'No se pudo cargar la configuración de precios.' }, { status: 500 })
    }
    return NextResponse.json({ settings: (data as PriceSettings | null) ?? null })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** PUT /api/ai/price-settings (admin+) — guarda la configuración de precios. */
export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Cuerpo inválido.' }, { status: 400 })
    }
    if (typeof body.use_products !== 'boolean' || typeof body.verify_prices !== 'boolean') {
      return NextResponse.json({ error: 'use_products y verify_prices deben ser booleanos.' }, { status: 400 })
    }
    if (body.conflict_action !== 'ask_approver' && body.conflict_action !== 'handoff') {
      return NextResponse.json({ error: 'Acción de conflicto inválida.' }, { status: 400 })
    }
    const minutes = body.approver_timeout_minutes
    if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 240) {
      return NextResponse.json({ error: 'Los minutos de espera deben estar entre 1 y 240.' }, { status: 400 })
    }

    const { error } = await supabase.from('ai_price_settings').upsert(
      {
        account_id: accountId,
        use_products: body.use_products,
        verify_prices: body.verify_prices,
        conflict_action: body.conflict_action,
        approver_timeout_minutes: minutes,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id' },
    )
    if (error) {
      console.error('[prices/settings PUT]', error)
      return NextResponse.json({ error: 'No se pudo guardar la configuración de precios.' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
