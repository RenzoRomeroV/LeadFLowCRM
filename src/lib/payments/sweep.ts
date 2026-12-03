import type { SupabaseClient } from '@supabase/supabase-js'
import type { Payment, PaymentSettings } from '@/types'
import { loadPaymentSettingsRaw, resolveApprovers } from './config'
import { notifyPaymentReview } from './notify'
import { STALE_AWAITING_MS } from './window'

const TAG = '[payments]'

async function admins(db: SupabaseClient, accountId: string): Promise<string[]> {
  const { data } = await db
    .from('profiles')
    .select('user_id')
    .eq('account_id', accountId)
    .in('account_role', ['owner', 'admin'])
  return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id)
}

/**
 * Recorre los pagos en revisión cuyo plazo venció: re-pregunta a los
 * encargados tras un "no me llegó", o escala al respaldo si nadie respondió.
 * Cada pago se reclama (next_check_at -> null) antes de avisar, así dos
 * ejecuciones simultáneas no duplican el aviso. Nunca lanza.
 */
export async function sweepPayments(
  db: SupabaseClient,
  now: Date,
): Promise<{ rechecked: number; escalated: number; cancelled: number }> {
  const result = { rechecked: 0, escalated: 0, cancelled: 0 }
  try {
    // Cobros que nunca recibieron comprobante en 7 días: se cancelan (condicional al estado).
    try {
      const cutoff = new Date(now.getTime() - STALE_AWAITING_MS).toISOString()
      const { data: stale, error: staleError } = await db
        .from('payments')
        .update({ status: 'cancelled', decided_at: now.toISOString(), next_check_at: null })
        .eq('status', 'awaiting_voucher')
        .or(`methods_sent_at.lt.${cutoff},and(methods_sent_at.is.null,created_at.lt.${cutoff})`)
        .select('id')
      if (staleError) console.error(`${TAG} stale awaiting cancel failed`, staleError)
      else result.cancelled = (stale ?? []).length
    } catch (err) {
      console.error(`${TAG} stale awaiting cancel failed`, err)
    }

    const { data, error } = await db
      .from('payments')
      .select('*')
      .eq('status', 'in_review')
      .not('next_check_at', 'is', null)
      .lte('next_check_at', now.toISOString())
      .limit(200)
    if (error) {
      console.error(`${TAG} sweep lookup failed`, error)
      return result
    }
    const settingsCache = new Map<string, PaymentSettings | null>()

    for (const p of (data ?? []) as Payment[]) {
      try {
        const patch: Record<string, unknown> = { next_check_at: null }
        const escalate = (p.retry_count ?? 0) < 1
        if (escalate && p.escalated_at) {
          // Ya escalado: solo se limpia el plazo.
          await db.from('payments').update(patch).eq('id', p.id).eq('status', 'in_review')
          continue
        }
        if (escalate) patch.escalated_at = now.toISOString()

        const { data: claimed, error: claimError } = await db
          .from('payments')
          .update(patch)
          .eq('id', p.id)
          .eq('status', 'in_review')
          .eq('next_check_at', p.next_check_at as string)
          .select('id')
        if (claimError) {
          console.error(`${TAG} sweep claim failed`, claimError)
          continue
        }
        if (!claimed || claimed.length === 0) continue

        if (!settingsCache.has(p.account_id)) {
          settingsCache.set(p.account_id, await loadPaymentSettingsRaw(db, p.account_id))
        }
        const settings = settingsCache.get(p.account_id) ?? { approver_user_ids: [], backup_user_id: null }

        const { data: contact } = p.contact_id
          ? await db.from('contacts').select('name, phone').eq('id', p.contact_id).maybeSingle()
          : { data: null }
        const c = contact as { name?: string | null; phone?: string | null } | null
        const customer = c?.name?.trim() || c?.phone || 'el cliente'
        const base = { accountId: p.account_id, conversationId: p.conversation_id, contactId: p.contact_id }

        if (escalate) {
          const backup = settings.backup_user_id
          const recipients = backup ? [backup] : await admins(db, p.account_id)
          await notifyPaymentReview(db, {
            ...base,
            recipients,
            title: `⏰ Nadie respondió la revisión del pago de ${customer}`,
            body: 'Revisa el pago en la conversación.',
          })
          result.escalated += 1
        } else {
          const recipients = await resolveApprovers(db, p.account_id, settings)
          await notifyPaymentReview(db, {
            ...base,
            recipients,
            title: `💰 ¿Ya llegó el pago de ${customer}?`,
            body: 'Confírmalo o márcalo como no recibido en la conversación.',
          })
          result.rechecked += 1
        }
      } catch (err) {
        console.error(`${TAG} sweep item failed`, err)
      }
    }
  } catch (err) {
    console.error(`${TAG} sweep failed`, err)
  }
  return result
}
