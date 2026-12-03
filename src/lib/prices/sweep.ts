import type { SupabaseClient } from '@supabase/supabase-js'
import type { PriceQuestion } from '@/types'
import { handOffPriceQuestion } from './question'

const TAG = '[prices]'

/**
 * Dudas de precio sin respuesta cuyo plazo venció: pasan a `handed_off` y la
 * conversación se traspasa a una persona. Cada duda se reclama (condicional a
 * `pending`) antes de avisar, así dos ejecuciones simultáneas no duplican el
 * aviso. Nunca lanza.
 */
export async function sweepPriceQuestions(
  db: SupabaseClient,
  now: Date,
): Promise<{ handedOff: number }> {
  const result = { handedOff: 0 }
  try {
    const { data, error } = await db
      .from('price_questions')
      .select('*')
      .eq('status', 'pending')
      .not('next_check_at', 'is', null)
      .lte('next_check_at', now.toISOString())
      .limit(200)
    if (error) {
      console.error(`${TAG} sweep lookup failed`, error)
      return result
    }
    for (const q of (data ?? []) as PriceQuestion[]) {
      try {
        const { data: claimed, error: claimError } = await db
          .from('price_questions')
          .update({ status: 'handed_off', next_check_at: null, updated_at: now.toISOString() })
          .eq('id', q.id)
          .eq('status', 'pending')
          .eq('next_check_at', q.next_check_at as string)
          .select('id')
        if (claimError) {
          console.error(`${TAG} sweep claim failed`, claimError)
          continue
        }
        if (!claimed || claimed.length === 0) continue
        await handOffPriceQuestion(db, {
          accountId: q.account_id,
          conversationId: q.conversation_id,
          contactId: q.contact_id,
          productName: q.product_name,
        })
        result.handedOff += 1
      } catch (err) {
        console.error(`${TAG} sweep item failed`, err)
      }
    }
  } catch (err) {
    console.error(`${TAG} sweep failed`, err)
  }
  return result
}
