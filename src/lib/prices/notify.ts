import type { SupabaseClient } from '@supabase/supabase-js'

/** Una notificación `price_question` por destinatario. Nunca lanza. */
export async function notifyPriceQuestion(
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
        type: 'price_question',
        conversation_id: args.conversationId,
        contact_id: args.contactId,
        title: args.title,
        body: args.body,
      })),
    )
    if (error) console.error('[prices] notification insert failed', error)
  } catch (err) {
    console.error('[prices] notifyPriceQuestion failed', err)
  }
}
