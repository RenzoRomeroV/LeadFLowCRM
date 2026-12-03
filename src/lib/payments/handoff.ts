import type { SupabaseClient } from '@supabase/supabase-js'
import { engineSendText } from '@/lib/flows/meta-send'
import type { PaymentSettings } from '@/types'
import { resolveApprovers } from './config'
import { notifyPaymentReview } from './notify'

const TAG = '[payments]'

/**
 * El cliente quiere pagar pero el bot no puede mandarle los métodos: le avisa
 * que un asesor lo atiende, pausa la IA, asigna al primer encargado si nadie
 * es responsable y avisa a los encargados. Cada paso es independiente y la
 * función nunca lanza (se llama desde el webhook).
 */
export async function handOffPayment(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string
    userId: string
    settings: Pick<PaymentSettings, 'handoff_message' | 'approver_user_ids'>
  },
): Promise<void> {
  const { accountId, conversationId, contactId, userId, settings } = args
  try {
    try {
      await engineSendText({
        accountId,
        userId,
        conversationId,
        contactId,
        text: settings.handoff_message ?? '',
        aiGenerated: true,
      })
    } catch (err) {
      console.error(`${TAG} handoff message failed`, err)
    }

    let approvers: string[] = []
    try {
      approvers = await resolveApprovers(db, accountId, settings)
    } catch (err) {
      console.error(`${TAG} handoff approvers lookup failed`, err)
    }

    try {
      const { data: conv } = await db
        .from('conversations')
        .select('assigned_agent_id')
        .eq('id', conversationId)
        .maybeSingle()
      const patch: Record<string, unknown> = { ai_autoreply_disabled: true }
      if (!(conv as { assigned_agent_id: string | null } | null)?.assigned_agent_id && approvers[0]) {
        patch.assigned_agent_id = approvers[0]
      }
      const { error } = await db.from('conversations').update(patch).eq('id', conversationId)
      if (error) console.error(`${TAG} handoff conversation update failed`, error)
    } catch (err) {
      console.error(`${TAG} handoff conversation update failed`, err)
    }

    let customer = 'el cliente'
    try {
      const { data } = await db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle()
      const c = data as { name?: string | null; phone?: string | null } | null
      customer = c?.name?.trim() || c?.phone || customer
    } catch (err) {
      console.error(`${TAG} handoff contact lookup failed`, err)
    }

    await notifyPaymentReview(db, {
      accountId,
      conversationId,
      contactId,
      recipients: approvers,
      title: `💬 ${customer} quiere pagar — atiéndelo`,
      body: 'El bot no puede enviarle los métodos de pago. Atiéndelo en la conversación.',
    })
  } catch (err) {
    console.error(`${TAG} handOffPayment failed`, err)
  }
}
