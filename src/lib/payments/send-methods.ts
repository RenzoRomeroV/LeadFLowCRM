import type { SupabaseClient } from '@supabase/supabase-js'
import { engineSendMedia, engineSendText } from '@/lib/flows/meta-send'
import { publicQrUrl } from './config'
import type { PaymentMethod, PaymentMethodKind, PaymentSettings } from '@/types'

const KIND_LABEL: Record<PaymentMethodKind, string> = { yape: 'Yape', plin: 'Plin' }

function fmt(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2)
}

function buildCaption(method: PaymentMethod, amount: number | null, concept: string | null): string {
  const base =
    method.instructions && method.instructions.trim()
      ? method.instructions.trim()
      : `Paga con ${KIND_LABEL[method.kind]} a *${method.holder_name}* (${method.phone})`
  const extras: string[] = []
  if (amount != null) extras.push(`Monto: S/ ${fmt(amount)}`)
  if (concept) extras.push(`Concepto: ${concept}`)
  return extras.length ? `${base} · ${extras.join(' · ')}` : base
}

/**
 * Envía al cliente los métodos de pago (QR como imagen, o texto si no hay QR)
 * y crea/reutiliza el pago en `awaiting_voucher`. Nunca lanza; false si no
 * se envió nada.
 */
export async function sendPaymentMethods(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string
    userId: string
    settings: PaymentSettings & { methods: PaymentMethod[] }
    amount: number | null
    concept: string | null
    method: PaymentMethodKind | null
  },
): Promise<boolean> {
  try {
    const { accountId, conversationId, contactId, userId, settings, amount, concept, method } = args
    const active = settings.methods.filter((m) => m.active !== false)
    const chosen = method ? active.filter((m) => m.kind === method) : active
    if (chosen.length === 0) return false

    let sent = 0
    for (const m of chosen) {
      try {
        const caption = buildCaption(m, amount, concept)
        if (m.qr_image_path) {
          await engineSendMedia({
            accountId,
            userId,
            conversationId,
            contactId,
            kind: 'image',
            link: publicQrUrl(m.qr_image_path),
            caption,
          })
        } else {
          await engineSendText({ accountId, userId, conversationId, contactId, text: caption, aiGenerated: true })
        }
        sent++
      } catch (err) {
        console.error('[payments] no se pudo enviar el método de pago', err)
      }
    }
    if (sent === 0) return false

    // Negocio abierto del contacto: aporta deal_id y monto de respaldo.
    const { data: deal } = await db
      .from('deals')
      .select('id, value')
      .eq('account_id', accountId)
      .eq('contact_id', contactId)
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const dealValue = deal && Number(deal.value) > 0 ? Number(deal.value) : null
    const expected = amount ?? dealValue
    const methodKind = chosen.length === 1 ? chosen[0].kind : null
    const nowIso = new Date().toISOString()

    const findOpen = async () => {
      const { data } = await db
        .from('payments')
        .select('id, status, expected_amount')
        .eq('conversation_id', conversationId)
        .in('status', ['awaiting_voucher', 'in_review'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      return data as { id: string; status: string; expected_amount: number | null } | null
    }
    const touchMethodsSent = async (id: string) => {
      // Solo se refresca la fecha de envío: nunca se toca el estado de un pago ya avanzado.
      const { error } = await db.from('payments').update({ methods_sent_at: nowIso }).eq('id', id)
      if (error) console.error('[payments] no se pudo actualizar el pago', error)
    }

    const current = await findOpen()

    if (current && current.status === 'in_review') {
      await touchMethodsSent(current.id)
    } else if (current) {
      const patch: Record<string, unknown> = { methods_sent_at: nowIso, updated_at: nowIso }
      if (expected != null) patch.expected_amount = expected
      if (concept) patch.concept = concept
      if (methodKind) patch.method_kind = methodKind
      const { error } = await db.from('payments').update(patch).eq('id', current.id)
      if (error) console.error('[payments] no se pudo actualizar el pago', error)
    } else {
      const { error } = await db.from('payments').insert({
        account_id: accountId,
        conversation_id: conversationId,
        contact_id: contactId,
        deal_id: deal?.id ?? null,
        method_kind: methodKind,
        concept,
        expected_amount: expected,
        status: 'awaiting_voucher',
        methods_sent_at: nowIso,
      })
      if (error) {
        if ((error as { code?: string }).code === '23505') {
          // Otro envío abrió el cobro primero: solo se refresca ese.
          const winner = await findOpen()
          if (winner) await touchMethodsSent(winner.id)
        } else {
          console.error('[payments] no se pudo crear el pago', error)
        }
      }
    }
    return true
  } catch (err) {
    console.error('[payments] sendPaymentMethods falló', err)
    return false
  }
}
