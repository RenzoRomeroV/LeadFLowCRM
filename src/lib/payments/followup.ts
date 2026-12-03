import type { SupabaseClient } from '@supabase/supabase-js'
import { engineSendText } from '@/lib/flows/meta-send'
import { engineSendTemplate } from '@/lib/automations/meta-send'
import { systemSender } from '@/lib/prices/question'
import { resolveTemplateRow } from '@/lib/whatsapp/template-body'
import type { Payment, PaymentSettings } from '@/types'
import { loadPaymentSettingsRaw } from './config'
import { STALE_AWAITING_MS, isWithinCustomerWindow } from './window'

const TAG = '[payments]'

/**
 * Seguimiento de cobros que esperan comprobante. Por cuenta con
 * cobros activos (`enabled`) y `followup_enabled`: recordatorio por texto (una vez, solo con la ventana de
 * 24 h abierta) o plantilla sin variables (una vez, solo con la ventana
 * cerrada). Nada si el cliente ya escribió tras el QR o si una persona atiende
 * (IA en pausa o agente asignado). Cada envío se reclama con un update condicional antes de
 * enviar; si el envío falla se registra y no se reintenta. Nunca lanza.
 */
export async function sweepFollowups(
  db: SupabaseClient,
  now: Date,
): Promise<{ reminders: number; templates: number }> {
  const result = { reminders: 0, templates: 0 }
  try {
    const { data: accounts, error: accError } = await db
      .from('payment_settings')
      .select('account_id')
      .eq('enabled', true)
      .eq('followup_enabled', true)
    if (accError) {
      console.error(`${TAG} followup accounts lookup failed`, accError)
      return result
    }
    let budget = 200
    for (const row of (accounts ?? []) as { account_id: string }[]) {
      if (budget <= 0) break
      try {
        const settings = await loadPaymentSettingsRaw(db, row.account_id)
        if (!settings || !settings.enabled || !settings.followup_enabled) continue
        const used = await sweepAccount(db, now, settings, budget, result)
        budget -= used
      } catch (err) {
        console.error(`${TAG} followup account failed`, err)
      }
    }
  } catch (err) {
    console.error(`${TAG} followup sweep failed`, err)
  }
  return result
}

async function sweepAccount(
  db: SupabaseClient,
  now: Date,
  settings: PaymentSettings,
  limit: number,
  result: { reminders: number; templates: number },
): Promise<number> {
  const minutes = settings.followup_reminder_minutes
  const dueBefore = new Date(now.getTime() - minutes * 60_000).toISOString()
  const staleBefore = new Date(now.getTime() - STALE_AWAITING_MS).toISOString()
  const { data, error } = await db
    .from('payments')
    .select('*')
    .eq('account_id', settings.account_id)
    .eq('status', 'awaiting_voucher')
    .not('methods_sent_at', 'is', null)
    .lte('methods_sent_at', dueBefore)
    .gt('methods_sent_at', staleBefore)
    .or('reminder_sent_at.is.null,followup_sent_at.is.null')
    .limit(limit)
  if (error) {
    console.error(`${TAG} followup lookup failed`, error)
    return 0
  }
  const payments = (data ?? []) as Payment[]
  if (payments.length === 0) return 0

  const sender = await systemSender(db, settings.account_id)
  if (!sender) return payments.length

  for (const p of payments) {
    try {
      const methodsSentAt = p.methods_sent_at as string
      const { data: conv } = await db
        .from('conversations')
        .select('last_inbound_at, ai_autoreply_disabled, assigned_agent_id')
        .eq('id', p.conversation_id)
        .maybeSingle()
      const c = conv as {
        last_inbound_at: string | null
        ai_autoreply_disabled: boolean | null
        assigned_agent_id: string | null
      } | null
      // IA en pausa o agente asignado = la conversación es de una persona.
      if (!c || c.ai_autoreply_disabled || c.assigned_agent_id) continue

      const { data: wrote } = await db
        .from('messages')
        .select('id')
        .eq('conversation_id', p.conversation_id)
        .eq('sender_type', 'customer')
        .gt('created_at', methodsSentAt)
        .limit(1)
      if (((wrote ?? []) as unknown[]).length > 0) continue

      if (!p.contact_id) continue
      const base = {
        accountId: p.account_id,
        userId: sender,
        conversationId: p.conversation_id,
        contactId: p.contact_id,
      }
      const windowOpen = isWithinCustomerWindow(c.last_inbound_at, now)

      if (windowOpen) {
        if (p.reminder_sent_at || !settings.followup_message) continue
        if (!(await claim(db, p.id, 'reminder_sent_at', now))) continue
        try {
          await engineSendText({ ...base, text: settings.followup_message })
          result.reminders += 1
        } catch (err) {
          console.error(`${TAG} followup reminder failed`, err)
        }
      } else {
        if (p.followup_sent_at || !settings.followup_template_name) continue
        if (!(await claim(db, p.id, 'followup_sent_at', now))) continue
        try {
          const resolved = await resolveTemplateRow(db, p.account_id, settings.followup_template_name)
          await engineSendTemplate({
            ...base,
            templateName: settings.followup_template_name,
            language: resolved.language,
          })
          result.templates += 1
        } catch (err) {
          console.error(`${TAG} followup template failed`, err)
        }
      }
    } catch (err) {
      console.error(`${TAG} followup item failed`, err)
    }
  }
  return payments.length
}

/** Reclama el envío: solo gana quien encuentra la columna aún vacía y el pago aún esperando. */
async function claim(
  db: SupabaseClient,
  paymentId: string,
  column: 'reminder_sent_at' | 'followup_sent_at',
  now: Date,
): Promise<boolean> {
  const { data, error } = await db
    .from('payments')
    .update({ [column]: now.toISOString() })
    .eq('id', paymentId)
    .eq('status', 'awaiting_voucher')
    .is(column, null)
    .select('id')
  if (error) {
    console.error(`${TAG} followup claim failed`, error)
    return false
  }
  return (data ?? []).length > 0
}
