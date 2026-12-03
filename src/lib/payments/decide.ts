import type { SupabaseClient } from '@supabase/supabase-js'
import { engineSendText } from '@/lib/flows/meta-send'
import { engineSendTemplate } from '@/lib/automations/meta-send'
import type { Payment, PaymentSettings } from '@/types'
import { loadPaymentSettingsRaw, resolveApprovers } from './config'
import { notifyPaymentReview } from './notify'
import { resolveTemplateRow } from '@/lib/whatsapp/template-body'
import { isWithinCustomerWindow } from './window'

const TAG = '[payments]'

type DecideError = 'not_found' | 'not_in_review' | 'operation_repeated' | 'operation_seen' | 'forbidden'

async function contactInfo(
  db: SupabaseClient,
  contactId: string | null,
): Promise<{ name: string; phone: string }> {
  if (!contactId) return { name: '', phone: '' }
  const { data } = await db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle()
  const c = data as { name?: string | null; phone?: string | null } | null
  return { name: c?.name?.trim() ?? '', phone: c?.phone ?? '' }
}

/**
 * Entrega el resultado de un pago al cliente respetando la ventana de 24 h de
 * WhatsApp: texto si está abierta; si no, la plantilla configurada (solo el
 * nombre, sin variables); si no hay plantilla o falla el envío, avisa al
 * asignado (o a los encargados). Nunca lanza.
 */
export async function deliverPaymentResult(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string
    userId: string
    text: string
    settings: Pick<PaymentSettings, 'result_template_name' | 'approver_user_ids'>
  },
): Promise<'sent' | 'template' | 'notified'> {
  const { accountId, conversationId, contactId, userId, text, settings } = args
  try {
    const { data: conv } = await db
      .from('conversations')
      .select('last_inbound_at, assigned_agent_id')
      .eq('id', conversationId)
      .maybeSingle()
    const c = conv as { last_inbound_at: string | null; assigned_agent_id: string | null } | null

    const base = { accountId, userId, conversationId, contactId }
    const windowOpen = isWithinCustomerWindow(c?.last_inbound_at ?? null, new Date())
    if (windowOpen) {
      try {
        await engineSendText({ ...base, text })
        return 'sent'
      } catch (err) {
        console.error(`${TAG} result message failed`, err)
      }
    } else if (settings.result_template_name) {
      try {
        const resolved = await resolveTemplateRow(db, accountId, settings.result_template_name)
        await engineSendTemplate({
          ...base,
          templateName: settings.result_template_name,
          language: resolved.language,
        })
        return 'template'
      } catch (err) {
        console.error(`${TAG} result template failed`, err)
      }
    }

    // Sin forma de escribirle: avisar a una persona.
    const contact = await contactInfo(db, contactId)
    const recipients = c?.assigned_agent_id
      ? [c.assigned_agent_id]
      : await resolveApprovers(db, accountId, settings)
    const customer = contact.name || contact.phone || 'el cliente'
    const callTail = contact.phone ? ` o llama al ${contact.phone}` : ''
    await notifyPaymentReview(db, {
      accountId,
      conversationId,
      contactId,
      recipients,
      title: windowOpen
        ? `⚠️ No pude enviarle a ${customer} el resultado de su pago por WhatsApp. Escríbele${callTail}.`
        : `⚠️ No pude avisarle a ${customer} el resultado de su pago porque venció la ventana de 24 h de WhatsApp. Envía una plantilla${callTail}.`,
      body: text,
    })
    return 'notified'
  } catch (err) {
    console.error(`${TAG} deliverPaymentResult failed`, err)
    return 'notified'
  }
}

/** Encargado de la cuenta o admin/owner. */
async function canDecide(
  db: SupabaseClient,
  accountId: string,
  actorUserId: string,
  settings: PaymentSettings | null,
): Promise<boolean> {
  const { data } = await db
    .from('profiles')
    .select('account_role')
    .eq('account_id', accountId)
    .eq('user_id', actorUserId)
    .maybeSingle()
  const role = (data as { account_role?: string } | null)?.account_role
  if (role === 'owner' || role === 'admin') return true
  if (role !== 'agent') return false
  const approvers = await resolveApprovers(db, accountId, settings ?? { approver_user_ids: [] })
  return approvers.includes(actorUserId)
}

async function loadInReview(
  db: SupabaseClient,
  accountId: string,
  paymentId: string,
): Promise<{ payment: Payment } | { error: 'not_found' | 'not_in_review' }> {
  const { data, error } = await db
    .from('payments')
    .select('*')
    .eq('id', paymentId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) console.error(`${TAG} payment lookup failed`, error)
  const payment = (data as Payment | null) ?? null
  if (!payment) return { error: 'not_found' }
  if (payment.status !== 'in_review') return { error: 'not_in_review' }
  return { payment }
}

async function actorName(db: SupabaseClient, accountId: string, userId: string): Promise<string> {
  const { data } = await db
    .from('profiles')
    .select('full_name')
    .eq('account_id', accountId)
    .eq('user_id', userId)
    .maybeSingle()
  return (data as { full_name?: string | null } | null)?.full_name?.trim() || 'un encargado'
}

/** La decisión quedó registrada pero no hay a quién escribirle: avisa a una persona. */
async function notifyDecisionWithoutCustomer(
  db: SupabaseClient,
  payment: Payment,
  settings: PaymentSettings | null,
  actorUserId: string,
): Promise<void> {
  try {
    const { data: conv } = await db
      .from('conversations')
      .select('assigned_agent_id')
      .eq('id', payment.conversation_id)
      .maybeSingle()
    const assigned = (conv as { assigned_agent_id: string | null } | null)?.assigned_agent_id
    const recipients = assigned
      ? [assigned]
      : await resolveApprovers(db, payment.account_id, settings ?? { approver_user_ids: [] })
    await notifyPaymentReview(db, {
      accountId: payment.account_id,
      conversationId: payment.conversation_id,
      contactId: payment.contact_id,
      recipients: recipients.length > 0 ? recipients : [actorUserId],
      title: '⚠️ La decisión del pago quedó registrada, pero no pude avisarle al cliente.',
      body: 'Escríbele desde la conversación.',
    })
  } catch (err) {
    console.error(`${TAG} notifyDecisionWithoutCustomer failed`, err)
  }
}

/** Quita "{nombre}" (y la coma que lo precede) cuando el contacto no tiene nombre. */
function renderConfirmed(message: string, name: string): string {
  if (name) return message.replaceAll('{nombre}', name)
  return message
    .replace(/\s*,?\s*\{nombre\}/g, '')
    .replace(/^[\s,]+/, '')
    .trim()
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

/**
 * Confirma un pago en revisión. ÚNICO camino hacia `confirmed`: solo lo llama
 * una persona autorizada (encargado o admin) desde la ruta de decisión.
 */
export async function confirmPayment(
  db: SupabaseClient,
  args: {
    accountId: string
    paymentId: string
    actorUserId: string
    amount: number
    operationNumber: string | null
    /** El encargado vio el aviso de número repetido y confirma de todos modos. */
    acknowledgeRepeated?: boolean
  },
): Promise<{ ok: true } | { ok: false; error: DecideError }> {
  const { accountId, paymentId, actorUserId, amount } = args
  const operationNumber = args.operationNumber?.trim() ? args.operationNumber.trim() : null

  const loaded = await loadInReview(db, accountId, paymentId)
  if ('error' in loaded) return { ok: false, error: loaded.error }
  const { payment } = loaded

  const settings = await loadPaymentSettingsRaw(db, accountId)
  if (!(await canDecide(db, accountId, actorUserId, settings))) return { ok: false, error: 'forbidden' }

  // Aviso explícito si el número (escrito o leído por la IA) ya aparece en otro intento.
  const opToCheck = operationNumber ?? payment.ai_check?.operationNumber?.trim() ?? null
  if (opToCheck && !args.acknowledgeRepeated) {
    const { data: seen, error: seenError } = await db
      .from('payments')
      .select('id')
      .eq('account_id', accountId)
      .eq('operation_number', opToCheck)
      .neq('status', 'cancelled')
      .neq('id', paymentId)
      .limit(1)
    if (seenError) console.error(`${TAG} operation lookup failed`, seenError)
    else if (seen && seen.length > 0) return { ok: false, error: 'operation_seen' }
  }

  const nowIso = new Date().toISOString()
  const { data: updated, error } = await db
    .from('payments')
    .update({
      status: 'confirmed',
      amount,
      operation_number: operationNumber,
      confirmed_by: actorUserId,
      confirmed_at: nowIso,
      decided_at: nowIso,
      next_check_at: null,
    })
    .eq('id', paymentId)
    .eq('account_id', accountId)
    .eq('status', 'in_review')
    .select('id')
  if (error) {
    if ((error as { code?: string }).code === '23505') return { ok: false, error: 'operation_repeated' }
    console.error(`${TAG} confirm update failed`, error)
    return { ok: false, error: 'not_in_review' }
  }
  if (!updated || updated.length === 0) return { ok: false, error: 'not_in_review' }

  // Efectos posteriores: ninguno puede deshacer ni frenar la confirmación.
  const contact = await contactInfo(db, payment.contact_id)
  if (settings?.confirm_stage_id && payment.deal_id) {
    try {
      const kind = payment.method_kind === 'plin' ? 'Plin' : 'Yape'
      const who = await actorName(db, accountId, actorUserId)
      const { data: result, error: rpcError } = await db.rpc('move_deal_stage', {
        p_deal_id: payment.deal_id,
        p_to_stage_id: settings.confirm_stage_id,
        p_actor: 'system',
        p_reason: `Pago ${kind} S/ ${fmt(amount)} confirmado por ${who}`,
      })
      if (rpcError) console.error(`${TAG} move_deal_stage failed`, rpcError)
      else if (result !== 'moved') console.info(`${TAG} deal not moved`, { result })
    } catch (err) {
      console.error(`${TAG} move deal failed`, err)
    }
  }
  if (settings?.confirm_tag_id && payment.contact_id) {
    try {
      const { error: tagError } = await db
        .from('contact_tags')
        .upsert(
          { contact_id: payment.contact_id, tag_id: settings.confirm_tag_id },
          { onConflict: 'contact_id,tag_id', ignoreDuplicates: true },
        )
      if (tagError) console.error(`${TAG} tagging failed`, tagError)
    } catch (err) {
      console.error(`${TAG} tagging failed`, err)
    }
  }
  if (settings && payment.contact_id) {
    await deliverPaymentResult(db, {
      accountId,
      conversationId: payment.conversation_id,
      contactId: payment.contact_id,
      userId: actorUserId,
      text: renderConfirmed(settings.confirmed_message ?? '', contact.name),
      settings,
    })
  } else {
    await notifyDecisionWithoutCustomer(db, payment, settings, actorUserId)
  }
  return { ok: true }
}

/**
 * "No me llegó": la primera vez agenda una nueva revisión; la segunda cierra
 * el pago como no recibido y avisa al cliente.
 */
export async function markNotReceived(
  db: SupabaseClient,
  args: { accountId: string; paymentId: string; actorUserId: string },
): Promise<{ ok: true; final: boolean } | { ok: false; error: DecideError }> {
  const { accountId, paymentId, actorUserId } = args
  const loaded = await loadInReview(db, accountId, paymentId)
  if ('error' in loaded) return { ok: false, error: loaded.error }
  const { payment } = loaded

  const settings = await loadPaymentSettingsRaw(db, accountId)
  if (!(await canDecide(db, accountId, actorUserId, settings))) return { ok: false, error: 'forbidden' }

  const nowIso = new Date().toISOString()
  if ((payment.retry_count ?? 0) < 1) {
    const wait = settings?.retry_minutes ?? 10
    const { data, error } = await db
      .from('payments')
      .update({ retry_count: 1, next_check_at: new Date(Date.now() + wait * 60_000).toISOString() })
      .eq('id', paymentId)
      .eq('account_id', accountId)
      .eq('status', 'in_review')
      .eq('retry_count', 0)
      .select('id')
    if (error) console.error(`${TAG} retry update failed`, error)
    if (error || !data || data.length === 0) return { ok: false, error: 'not_in_review' }
    return { ok: true, final: false }
  }

  const { data, error } = await db
    .from('payments')
    .update({ status: 'not_received', decided_at: nowIso, next_check_at: null })
    .eq('id', paymentId)
    .eq('account_id', accountId)
    .eq('status', 'in_review')
    .select('id')
  if (error) console.error(`${TAG} not_received update failed`, error)
  if (error || !data || data.length === 0) return { ok: false, error: 'not_in_review' }

  if (settings && payment.contact_id) {
    await deliverPaymentResult(db, {
      accountId,
      conversationId: payment.conversation_id,
      contactId: payment.contact_id,
      userId: actorUserId,
      text: settings.not_received_message ?? '',
      settings,
    })
  } else {
    await notifyDecisionWithoutCustomer(db, payment, settings, actorUserId)
  }
  return { ok: true, final: true }
}
