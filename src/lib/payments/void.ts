import type { SupabaseClient } from '@supabase/supabase-js'

const TAG = '[payments]'

/**
 * Anula un pago confirmado (solo owner/admin). No toca el negocio ni la
 * etiqueta: el pago pasa a `voided` y el índice único de confirmados libera
 * el número de operación. Se llama con service role desde la ruta del
 * servidor; el navegador no tiene permisos de escritura sobre `payments`.
 */
export async function voidPayment(
  db: SupabaseClient,
  args: { accountId: string; paymentId: string; actorUserId: string },
): Promise<{ ok: true } | { ok: false; error: 'not_found' | 'not_confirmed' | 'forbidden' }> {
  const { accountId, paymentId, actorUserId } = args

  const { data: profile } = await db
    .from('profiles')
    .select('account_role')
    .eq('account_id', accountId)
    .eq('user_id', actorUserId)
    .maybeSingle()
  const role = (profile as { account_role?: string } | null)?.account_role
  if (role !== 'owner' && role !== 'admin') return { ok: false, error: 'forbidden' }

  const { data: found, error: findError } = await db
    .from('payments')
    .select('id')
    .eq('id', paymentId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (findError) console.error(`${TAG} void lookup failed`, findError)
  if (!found) return { ok: false, error: 'not_found' }

  const { data: updated, error } = await db
    .from('payments')
    .update({ status: 'voided', voided_by: actorUserId, voided_at: new Date().toISOString() })
    .eq('id', paymentId)
    .eq('account_id', accountId)
    .eq('status', 'confirmed')
    .select('id')
  if (error) console.error(`${TAG} void update failed`, error)
  if (error || !updated || updated.length === 0) return { ok: false, error: 'not_confirmed' }
  return { ok: true }
}
