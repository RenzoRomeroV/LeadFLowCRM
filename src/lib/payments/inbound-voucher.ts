import type { SupabaseClient } from '@supabase/supabase-js'
import { loadAiConfig } from '@/lib/ai/config'
import { readVoucherImage } from '@/lib/ai/vision'
import { engineSendText } from '@/lib/flows/meta-send'
import type { Payment, VoucherCheck } from '@/types'
import { loadPaymentSettings, resolveApprovers } from './config'
import { evaluateVoucher } from './evaluate-voucher'
import { notifyPaymentReview } from './notify'
import { STALE_AWAITING_MS } from './window'

const TAG = '[payments]'
const DAY_MS = 24 * 60 * 60 * 1000

const FLAG_TEXT: Record<string, string> = {
  not_a_voucher: 'no parece un comprobante',
  amount_mismatch: 'el monto no coincide',
  amount_unreadable: 'no se pudo leer el monto',
  holder_mismatch: 'el titular no coincide',
  date_not_today: 'la fecha no es de hoy',
  date_unreadable: 'no se pudo leer la fecha',
  operation_repeated: 'número de operación repetido',
  operation_unreadable: 'no se pudo leer el número de operación',
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

function buildBody(payment: Payment, check: VoucherCheck | null): string {
  const parts: string[] = []
  const expected = payment.expected_amount != null ? `S/ ${fmt(Number(payment.expected_amount))}` : null
  if (check?.amount != null) {
    parts.push(`Monto leído S/ ${fmt(check.amount)}${expected ? ` (esperado ${expected})` : ''}`)
  } else if (expected) {
    parts.push(`Monto esperado ${expected}`)
  }
  const kind = check?.app ?? payment.method_kind
  if (kind) parts.push(`Método: ${kind === 'plin' ? 'Plin' : 'Yape'}`)
  if (check?.operationNumber) parts.push(`Operación: ${check.operationNumber}`)
  if (check) {
    parts.push(
      check.flags.length === 0
        ? 'La IA no vio nada raro'
        : `Alertas: ${check.flags.map((f) => FLAG_TEXT[f] ?? f).join(', ')}`,
    )
  }
  return parts.join(' · ')
}

const OPEN_STATUSES = ['awaiting_voucher', 'in_review']

async function customerLabel(db: SupabaseClient, contactId: string): Promise<string> {
  const { data } = await db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle()
  const c = data as { name?: string | null; phone?: string | null } | null
  return c?.name?.trim() || c?.phone || 'el cliente'
}

async function findOpenPayment(db: SupabaseClient, conversationId: string): Promise<Payment | null | 'error'> {
  const { data, error } = await db
    .from('payments')
    .select('*')
    .eq('conversation_id', conversationId)
    .in('status', OPEN_STATUSES)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error(`${TAG} open payment lookup failed`, error)
    return 'error'
  }
  return (data as Payment | null) ?? null
}

/** Suma el id del mensaje sin perder los de imágenes concurrentes (relee justo antes). */
async function appendVoucherMessage(db: SupabaseClient, paymentId: string, messageId: string): Promise<void> {
  const { data, error } = await db
    .from('payments')
    .select('voucher_message_ids')
    .eq('id', paymentId)
    .maybeSingle()
  if (error) {
    console.error(`${TAG} could not re-read payment to append voucher`, error)
    return
  }
  const ids = ((data as { voucher_message_ids: string[] | null } | null)?.voucher_message_ids ?? []).slice()
  if (ids.includes(messageId)) return
  ids.push(messageId)
  const { error: updError } = await db.from('payments').update({ voucher_message_ids: ids }).eq('id', paymentId)
  if (updError) console.error(`${TAG} could not append voucher image`, updError)
}

async function appendAndRenotify(
  db: SupabaseClient,
  settings: NonNullable<Awaited<ReturnType<typeof loadPaymentSettings>>>,
  a: { accountId: string; conversationId: string; contactId: string; messageId: string },
  paymentId: string,
): Promise<void> {
  await appendVoucherMessage(db, paymentId, a.messageId)
  const approvers = await resolveApprovers(db, a.accountId, settings)
  const customer = await customerLabel(db, a.contactId)
  await notifyPaymentReview(db, {
    accountId: a.accountId,
    conversationId: a.conversationId,
    contactId: a.contactId,
    recipients: approvers,
    title: `💰 Llegó otra imagen del comprobante de ${customer}`,
    body: 'Revisa el pago en la conversación.',
  })
}

/**
 * Una imagen entrante en una conversación con cobro abierto: la pasa a
 * revisión humana (nunca confirma). Apagado por defecto. El pago se reclama
 * de forma atómica ANTES de leer con IA, para que dos imágenes simultáneas no
 * dupliquen el aviso y un corte no deje el pago sin avanzar.
 * Devuelve true si tomó la imagen como comprobante (reclamó, agregó o reabrió).
 */
export async function handleInboundPaymentImage(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string
    messageId: string
    mediaUrl: string
    userId: string
  },
): Promise<boolean> {
  const { accountId, conversationId, contactId, messageId, mediaUrl, userId } = args

  const settings = await loadPaymentSettings(db, accountId)
  if (!settings) return false
  const common = { accountId, conversationId, contactId, messageId }
  const nextCheckAt = () =>
    new Date(Date.now() + (settings.approver_timeout_minutes ?? 10) * 60_000).toISOString()

  let payment: Payment // el pago que quedó reclamado por esta imagen
  let open = await findOpenPayment(db, conversationId)
  if (open === 'error') return false
  if (open && open.status === 'awaiting_voucher') {
    // Un cobro abandonado hace más de 7 días ya no es "abierto" (lo cancela el barrido).
    const ref = open.methods_sent_at ?? open.created_at
    const t = ref ? new Date(ref).getTime() : NaN
    if (!Number.isNaN(t) && Date.now() - t > STALE_AWAITING_MS) open = null
  }

  if (open) {
    if (open.status === 'in_review') {
      await appendAndRenotify(db, settings, common, open.id)
      return true
    }
    // awaiting_voucher: reclamo atómico.
    const { data: claimed, error } = await db
      .from('payments')
      .update({
        status: 'in_review',
        next_check_at: nextCheckAt(),
        voucher_message_ids: [...(open.voucher_message_ids ?? []), messageId],
      })
      .eq('id', open.id)
      .eq('status', 'awaiting_voucher')
      .select('id')
    if (error) {
      console.error(`${TAG} could not claim payment for review`, error)
      return false
    }
    if (!claimed || claimed.length === 0) {
      // Otra imagen lo reclamó primero: esta solo se agrega.
      await appendAndRenotify(db, settings, common, open.id)
      return true
    }
    payment = open
  } else {
    // Sin pago abierto: solo se reabre si el más reciente quedó en not_received.
    const { data: lastRow, error } = await db
      .from('payments')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) {
      console.error(`${TAG} last payment lookup failed`, error)
      return false
    }
    const last = (lastRow as Payment | null) ?? null
    if (!last || last.status !== 'not_received') return false
    const ref = last.decided_at ?? last.methods_sent_at ?? last.created_at
    if (!ref || Date.now() - new Date(ref).getTime() > DAY_MS) return false

    const { data: created, error: insError } = await db
      .from('payments')
      .insert({
        account_id: accountId,
        conversation_id: conversationId,
        contact_id: contactId,
        deal_id: last.deal_id,
        method_kind: last.method_kind,
        concept: last.concept,
        expected_amount: last.expected_amount,
        status: 'in_review',
        next_check_at: nextCheckAt(),
        voucher_message_ids: [messageId],
      })
      .select('id')
      .single()
    if (insError || !created) {
      if ((insError as { code?: string } | null)?.code === '23505') {
        // Otra imagen abrió el intento primero: esta solo se agrega.
        const winner = await findOpenPayment(db, conversationId)
        if (winner && winner !== 'error') {
          await appendAndRenotify(db, settings, common, winner.id)
          return true
        }
        return false
      }
      console.error(`${TAG} could not open a new payment attempt`, insError)
      return false
    }
    payment = { ...last, id: (created as { id: string }).id }
  }

  const paymentId = payment.id

  // Ya reclamado: lectura con IA (opcional; un fallo no frena la revisión humana).
  let check: VoucherCheck | null = null
  if (settings.ai_reviews_vouchers && mediaUrl.startsWith('https://')) {
    try {
      const config = await loadAiConfig(db, accountId)
      if (config) {
        const { reading, totalTokens } = await readVoucherImage(config, mediaUrl, { timeoutMs: 12000 })
        console.info(`${TAG} voucher`, { accountId, paymentId, tokens: totalTokens })
        let known: { operation_number: string | null }[] = []
        if (reading.operationNumber) {
          // Solo se busca el número leído (no se cargan todos los de la cuenta).
          const { data, error: knownError } = await db
            .from('payments')
            .select('operation_number')
            .eq('account_id', accountId)
            .eq('operation_number', reading.operationNumber)
            .neq('status', 'cancelled')
            .neq('id', paymentId)
            .limit(1)
          if (knownError) console.error(`${TAG} known operations lookup failed`, knownError)
          known = (data ?? []) as { operation_number: string | null }[]
        }
        check = evaluateVoucher(reading, {
          holderNames: settings.methods.map((m) => m.holder_name),
          expectedAmount: payment.expected_amount != null ? Number(payment.expected_amount) : null,
          tolerance: Number(settings.amount_tolerance ?? 0),
          now: new Date(),
          knownOperationNumbers: known.map((r) => r.operation_number).filter((v): v is string => !!v),
        })
      }
    } catch (err) {
      console.error(`${TAG} voucher reading failed`, err)
      check = null
    }
  }
  if (check) {
    const patch: Record<string, unknown> = { ai_check: check }
    if (check.operationNumber) patch.operation_number = check.operationNumber
    const { error } = await db.from('payments').update(patch).eq('id', paymentId)
    if (error) console.error(`${TAG} could not save AI check`, error)
  }

  // Aviso al cliente.
  try {
    await engineSendText({ accountId, userId, conversationId, contactId, text: settings.pending_message ?? '' })
  } catch (err) {
    console.error(`${TAG} pending message failed`, err)
  }

  // Pausar la IA y asignar al primer encargado si no hay responsable.
  const approvers = await resolveApprovers(db, accountId, settings)
  try {
    const { data: conv } = await db
      .from('conversations')
      .select('assigned_agent_id')
      .eq('id', conversationId)
      .maybeSingle()
    const convPatch: Record<string, unknown> = { ai_autoreply_disabled: true }
    if (!(conv as { assigned_agent_id: string | null } | null)?.assigned_agent_id && approvers[0]) {
      convPatch.assigned_agent_id = approvers[0]
    }
    const { error } = await db.from('conversations').update(convPatch).eq('id', conversationId)
    if (error) console.error(`${TAG} conversation update failed`, error)
  } catch (err) {
    console.error(`${TAG} conversation update failed`, err)
  }

  const customer = await customerLabel(db, contactId)
  await notifyPaymentReview(db, {
    accountId,
    conversationId,
    contactId,
    recipients: approvers,
    title: `💰 Revisa el pago de ${customer}`,
    body: buildBody(payment, check),
  })
  return true
}
