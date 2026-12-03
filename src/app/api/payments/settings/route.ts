import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { validatePaymentSettings } from '@/lib/payments/validate-settings'
import { publicQrUrl } from '@/lib/payments/config'
import { canEnablePayments, findForeignRefs, refsToVerify } from '@/lib/payments/settings-refs'
import type { PaymentMethod, PaymentSettings } from '@/types'

/**
 * GET /api/payments/settings
 * Cualquier miembro lee la configuración (sin fila = todo apagado) y los
 * métodos de cobro (con la URL pública del QR).
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()

    const [{ data: settings, error }, { data: methods, error: methodsError }] = await Promise.all([
      supabase.from('payment_settings').select('*').eq('account_id', accountId).maybeSingle(),
      supabase
        .from('payment_methods')
        .select('*')
        .eq('account_id', accountId)
        .order('position', { ascending: true }),
    ])
    if (error || methodsError) {
      console.error('[payments/settings GET]', error ?? methodsError)
      return NextResponse.json({ error: 'No se pudo cargar la configuración de cobros.' }, { status: 500 })
    }

    return NextResponse.json({
      settings: (settings as PaymentSettings | null) ?? null,
      methods: ((methods ?? []) as PaymentMethod[]).map((m) => ({
        ...m,
        qr_url: m.qr_image_path ? publicQrUrl(m.qr_image_path) : null,
      })),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** PUT /api/payments/settings (admin+) — guarda la configuración de la cuenta. */
export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')

    const body = await request.json().catch(() => null)
    const parsed = validatePaymentSettings(body)
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const v = parsed.value

    // Los encargados y el respaldo deben ser miembros de esta cuenta.
    const wanted = new Set([...v.approver_user_ids, ...(v.backup_user_id ? [v.backup_user_id] : [])])
    if (wanted.size > 0) {
      const { data: members } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('account_id', accountId)
        .in('user_id', Array.from(wanted))
      const found = new Set((members ?? []).map((m: { user_id: string }) => m.user_id))
      if (Array.from(wanted).some((id) => !found.has(id))) {
        return NextResponse.json({ error: 'Un encargado no pertenece a esta cuenta.' }, { status: 400 })
      }
    }

    const { data: stored } = await supabase
      .from('payment_settings')
      .select('confirm_stage_id, confirm_tag_id, result_template_name, followup_template_name, approver_template_name')
      .eq('account_id', accountId)
      .maybeSingle()
    const foreign = await findForeignRefs(
      supabase,
      accountId,
      refsToVerify(
        stored,
        {
          ...v,
          // Solo se verifica la plantilla de una función que quedó encendida.
          followup_template_name: v.followup_enabled ? v.followup_template_name : null,
          approver_template_name: v.approver_whatsapp_enabled ? v.approver_template_name : null,
        },
        v.enabled,
      ),
    )
    if (foreign.length > 0) {
      const labels = {
        confirm_stage_id: 'La etapa elegida',
        confirm_tag_id: 'La etiqueta elegida',
        result_template_name: 'La plantilla elegida',
        followup_template_name: 'La plantilla de seguimiento',
        approver_template_name: 'La plantilla de aviso al encargado',
      } as const
      return NextResponse.json(
        {
          error: `${labels[foreign[0]]} no pertenece a esta cuenta o no está disponible.`,
          field: foreign[0],
        },
        { status: 400 },
      )
    }

    if (v.enabled) {
      const { data: methodRows } = await supabase
        .from('payment_methods')
        .select('active, phone')
        .eq('account_id', accountId)
      if (!canEnablePayments((methodRows ?? []) as { active: boolean; phone: string }[])) {
        return NextResponse.json(
          { error: 'Agrega al menos un método de pago activo con su número antes de activar el cobro.' },
          { status: 400 },
        )
      }
    }

    const { error } = await supabase
      .from('payment_settings')
      .upsert({ ...v, account_id: accountId, updated_at: new Date().toISOString() }, { onConflict: 'account_id' })
    if (error) {
      console.error('[payments/settings PUT]', error)
      return NextResponse.json({ error: 'No se pudo guardar la configuración de cobros.' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
