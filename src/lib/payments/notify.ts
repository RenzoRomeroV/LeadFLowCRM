import type { SupabaseClient } from '@supabase/supabase-js'
import { notifyApproversByWhatsApp } from './approver-whatsapp'

/** Una notificación `payment_review` por encargado. Nunca lanza. */
export async function notifyPaymentReview(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string | null
    recipients: string[]
    title: string
    body: string
  },
): Promise<void> {
  try {
    if (args.recipients.length === 0) return
    const { error } = await db.from('notifications').insert(
      args.recipients.map((userId) => ({
        account_id: args.accountId,
        user_id: userId,
        type: 'payment_review',
        conversation_id: args.conversationId,
        contact_id: args.contactId,
        title: args.title,
        body: args.body,
      })),
    )
    if (error) console.error('[payments] notification insert failed', error)
  } catch (err) {
    console.error('[payments] notifyPaymentReview failed', err)
  }
  // Después del aviso del CRM y aislado: si WhatsApp falla, el CRM ya llegó.
  try {
    await notifyApproversByWhatsApp(db, { accountId: args.accountId, recipients: args.recipients })
  } catch (err) {
    console.error('[payments] approver whatsapp failed', err)
  }
}
