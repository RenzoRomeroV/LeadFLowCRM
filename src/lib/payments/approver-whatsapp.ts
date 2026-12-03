import type { SupabaseClient } from '@supabase/supabase-js'
import { sendTemplateMessage } from '@/lib/whatsapp/meta-api'
import { decrypt } from '@/lib/whatsapp/encryption'
import { resolveTemplateRow } from '@/lib/whatsapp/template-body'
import { loadPaymentSettingsRaw } from './config'
import { isSimpleResultTemplate } from './settings-eligibility'

const TAG = '[payments]'

/**
 * Aviso opcional al encargado por WhatsApp (plantilla aprobada sin variables).
 * Usa el helper de bajo nivel de Meta con las credenciales de la cuenta: NO crea
 * contactos, conversaciones ni mensajes en la bandeja. Apagado por defecto.
 * Nunca lanza.
 */
export async function notifyApproversByWhatsApp(
  db: SupabaseClient,
  args: { accountId: string; recipients: string[] },
): Promise<void> {
  try {
    if (args.recipients.length === 0) return
    const settings = await loadPaymentSettingsRaw(db, args.accountId)
    if (!settings || settings.approver_whatsapp_enabled !== true) return
    const templateName = settings.approver_template_name
    if (!templateName) return

    const phones = settings.approver_phones ?? {}
    const targets = args.recipients
      .map((id) => (phones[id] ?? '').replace(/\D/g, ''))
      .filter((p) => p !== '')
    if (targets.length === 0) return

    const resolved = await resolveTemplateRow(db, args.accountId, templateName)
    const row = resolved.row as
      | { status?: string; body_text?: string | null; header_type?: string | null; header_content?: string | null }
      | null
    if (!row || String(row.status ?? '').toUpperCase() !== 'APPROVED' || !isSimpleResultTemplate(row)) {
      console.error(`${TAG} approver template not usable (must be approved, no variables)`, templateName)
      return
    }

    const { data: config } = await db
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', args.accountId)
      .maybeSingle()
    if (!config) return
    const accessToken = decrypt(config.access_token as string)

    for (const to of new Set(targets)) {
      try {
        await sendTemplateMessage({
          phoneNumberId: config.phone_number_id as string,
          accessToken,
          to,
          templateName,
          language: resolved.language,
          template: row as never,
        })
      } catch (err) {
        console.error(`${TAG} approver whatsapp failed`, err)
      }
    }
  } catch (err) {
    console.error(`${TAG} notifyApproversByWhatsApp failed`, err)
  }
}
