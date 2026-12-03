/**
 * A prospect answers a Captador de Clientes message. Called by the WhatsApp
 * webhook for every inbound message, before the pipeline and the chatbot:
 *  - "No, gracias" (button or a clear typed "no") → excluded forever, one
 *    polite goodbye, no deal, no bot.
 *  - "Sí" → interested; the bot answers (it normally ignores button taps).
 *  - anything else from a contacted prospect → replied; business as usual.
 * Never throws: on any error the webhook proceeds as for any message.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'
import { optOutProspect } from './opt-out'
import { isRejection, parseProspectPayload } from './replies'

export const COURTESY_REPLY = 'Entendido, gracias por su tiempo. No volveremos a escribirle.'

export interface ProspectInboundOutcome {
  skipDeal: boolean
  skipAi: boolean
  forceAi: boolean
}

const NONE: ProspectInboundOutcome = { skipDeal: false, skipAi: false, forceAi: false }
const DECLINED: ProspectInboundOutcome = { skipDeal: true, skipAi: true, forceAi: false }
const ALREADY_DECLINED = ['not_interested', 'opted_out']

interface ProspectRow {
  id: string
  status: string
  phone_normalized: string | null
  contact_id: string | null
}

export async function handleProspectInbound(
  db: SupabaseClient,
  args: {
    accountId: string
    contactId: string
    conversationId: string
    interactiveReplyId: string | null
    text: string
    configOwnerUserId: string
  },
): Promise<ProspectInboundOutcome> {
  try {
    const columns = 'id, status, phone_normalized, contact_id'
    const now = new Date().toISOString()

    const decline = async (p: ProspectRow, reason: 'button' | 'text') => {
      if (ALREADY_DECLINED.includes(p.status)) return DECLINED
      // Conditional: only the message that actually flips the row says
      // goodbye (two "no" processed at once must not send two).
      const { data: changed } = await db
        .from('prospects')
        .update({ status: 'not_interested', responded_at: now, updated_at: now })
        .eq('account_id', args.accountId)
        .eq('id', p.id)
        .not('status', 'in', `(${ALREADY_DECLINED.join(',')})`)
        .select('id')
      if (!changed || (changed as unknown[]).length === 0) return DECLINED
      await optOutProspect(db, {
        accountId: args.accountId,
        phoneNormalized: p.phone_normalized,
        contactId: p.contact_id ?? args.contactId,
        reason,
        userId: args.configOwnerUserId,
      })
      try {
        await sendMessageToConversation(db, args.accountId, {
          conversationId: args.conversationId,
          messageType: 'text',
          contentText: COURTESY_REPLY,
        })
      } catch (err) {
        console.error('[prospecting] courtesy reply failed:', err)
      }
      return DECLINED
    }

    const payload = parseProspectPayload(args.interactiveReplyId)
    if (payload) {
      const { data } = await db
        .from('prospects')
        .select(columns)
        .eq('account_id', args.accountId)
        .eq('id', payload.prospectId)
        .maybeSingle()
      const p = data as ProspectRow | null
      if (!p) return NONE
      if (payload.kind === 'no') return decline(p, 'button')
      if (!ALREADY_DECLINED.includes(p.status)) {
        await db
          .from('prospects')
          .update({ status: 'interested', responded_at: now, updated_at: now })
          .eq('account_id', args.accountId)
          .eq('id', p.id)
      }
      return { skipDeal: false, skipAi: false, forceAi: true }
    }

    if (args.interactiveReplyId || !args.text.trim()) return NONE
    const { data } = await db
      .from('prospects')
      .select(columns)
      .eq('account_id', args.accountId)
      .eq('contact_id', args.contactId)
      .order('sent_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle()
    const p = data as ProspectRow | null
    if (!p) return NONE
    // Already said no: repeating it stays silent (no deal, no bot).
    if (ALREADY_DECLINED.includes(p.status)) return isRejection(args.text) ? DECLINED : NONE
    if (p.status !== 'sent' && p.status !== 'replied') return NONE
    if (isRejection(args.text)) return decline(p, 'text')
    if (p.status === 'sent') {
      await db
        .from('prospects')
        .update({ status: 'replied', responded_at: now, updated_at: now })
        .eq('account_id', args.accountId)
        .eq('id', p.id)
    }
    return NONE
  } catch (err) {
    console.error('[prospecting] inbound handling failed:', err)
    return NONE
  }
}
