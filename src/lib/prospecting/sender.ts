/**
 * The drip sender behind Captador de Clientes campaigns. Run by the cron
 * every minute: per account (one WhatsApp number) it sends at most one
 * approved template, only inside the sending window, under the daily
 * limit, never sooner than `interval_minutes` after the last send (enforced
 * atomically by the claim_prospect_send RPC), and it pauses the whole
 * account when the number's quality drops or too many prospects say no.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveAuditUserId } from '@/lib/api/v1/contacts'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getPhoneNumberHealth } from '@/lib/whatsapp/meta-api'
import { parseQualityRating } from '@/lib/whatsapp/phone-health'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'
import { PROSPECT_TAG, tagContact } from './opt-out'
import { DEFAULT_PACING, isWithinWindow, startOfLocalDay, type PacingSettings } from './schedule'
import { classifySendError } from './send-errors'
import { buildProspectSendParams, renderTemplateBody } from './template-params'

export type SendOutcome = 'sent' | 'failed' | 'outside_window' | 'daily_limit' | 'paused' | 'not_due' | 'empty'

const QUALITY_CHECK_MS = 30 * 60 * 1000
const MAX_REJECTION_RATE = 0.15
const MIN_SENT_FOR_RATE = 10
/** Unexplained failures in a row before the account pauses. */
const MAX_CONSECUTIVE_FAILURES = 3
const OFFER_LABEL: Record<string, string> = { automation: 'automatización', web: 'página web' }

interface SettingsRow extends PacingSettings {
  paused_reason: string | null
  last_quality_checked_at: string | null
  consecutive_failures: number | null
  rate_check_since: string | null
}

async function updateSettings(db: SupabaseClient, accountId: string, patch: Record<string, unknown>, now: Date) {
  await db
    .from('prospecting_settings')
    .update({ ...patch, updated_at: now.toISOString() })
    .eq('account_id', accountId)
}

async function pause(db: SupabaseClient, accountId: string, reason: string, now: Date) {
  await updateSettings(db, accountId, { paused_reason: reason, paused_at: now.toISOString() }, now)
}

/** Fresh quality from Meta every 30 min; true when sending must pause. */
async function qualityForcesPause(db: SupabaseClient, accountId: string, s: SettingsRow, now: Date): Promise<boolean> {
  const checkedAt = s.last_quality_checked_at ? Date.parse(s.last_quality_checked_at) : 0
  if (now.getTime() - checkedAt < QUALITY_CHECK_MS) return false
  const { data: config } = await db
    .from('whatsapp_config')
    .select('phone_number_id, access_token')
    .eq('account_id', accountId)
    .maybeSingle()
  const c = config as { phone_number_id: string; access_token: string } | null
  if (!c?.phone_number_id || !c.access_token) return false
  try {
    const health = await getPhoneNumberHealth({ phoneNumberId: c.phone_number_id, accessToken: decrypt(c.access_token) })
    const quality = parseQualityRating(health.quality_rating)
    await updateSettings(db, accountId, { last_quality: quality, last_quality_checked_at: now.toISOString() }, now)
    if (quality === 'YELLOW' || quality === 'RED') {
      await pause(db, accountId, quality === 'RED' ? 'quality_red' : 'quality_yellow', now)
      return true
    }
  } catch (err) {
    console.error('[prospecting] quality check failed:', err)
  }
  return false
}

async function countSince(
  db: SupabaseClient,
  accountId: string,
  column: 'sent_at' | 'responded_at',
  since: Date,
  statuses?: string[],
): Promise<number> {
  let q = db.from('prospects').select('id', { count: 'exact', head: true }).eq('account_id', accountId)
  if (statuses) q = q.in('status', statuses)
  const { count } = await q.gte(column, since.toISOString())
  return count ?? 0
}

export async function sendNextForAccount(db: SupabaseClient, accountId: string, now: Date): Promise<SendOutcome> {
  const { data: row } = await db.from('prospecting_settings').select('*').eq('account_id', accountId).maybeSingle()
  if (!row) return 'empty'
  const s = { ...DEFAULT_PACING, ...(row as Partial<SettingsRow>) } as SettingsRow
  if (s.paused_reason) return 'paused'
  if (!isWithinWindow(s, now)) return 'outside_window'

  const dayStart = startOfLocalDay(s.timezone, now)
  const sentToday = await countSince(db, accountId, 'sent_at', dayStart)
  if (sentToday >= s.daily_limit) return 'daily_limit'

  if (await qualityForcesPause(db, accountId, s, now)) return 'paused'

  // Rejection rate since local midnight — or since the last "Reanudar",
  // so resuming after an opt_out_rate pause is not undone on the next tick.
  const resumedAt = s.rate_check_since ? new Date(s.rate_check_since) : null
  const rateSince = resumedAt && resumedAt > dayStart ? resumedAt : dayStart
  const sentForRate = rateSince === dayStart ? sentToday : await countSince(db, accountId, 'sent_at', rateSince)
  if (sentForRate >= MIN_SENT_FOR_RATE) {
    const rejected = await countSince(db, accountId, 'responded_at', rateSince, ['not_interested', 'opted_out'])
    if (rejected / sentForRate > MAX_REJECTION_RATE) {
      await pause(db, accountId, 'opt_out_rate', now)
      return 'paused'
    }
  }

  const { data: claimed, error: claimErr } = await db.rpc('claim_prospect_send', { p_account_id: accountId })
  if (claimErr) throw new Error(claimErr.message)
  const slot = (Array.isArray(claimed) ? claimed[0] : claimed) as { prospect_id: string; campaign_id: string } | undefined
  if (!slot?.prospect_id) return 'not_due'

  const nowIso = now.toISOString()
  const updateProspect = (patch: Record<string, unknown>) =>
    db
      .from('prospects')
      .update({ ...patch, updated_at: nowIso })
      .eq('account_id', accountId)
      .eq('id', slot.prospect_id)
  // Account-wide problem: the prospect goes back to "approved" (it will be
  // sent after the user fixes it and resumes) and the whole account pauses.
  const pauseAndRequeue = async (reason: string, extra: Record<string, unknown> = {}): Promise<SendOutcome> => {
    await updateProspect({ status: 'approved', ...extra })
    await pause(db, accountId, reason, now)
    return 'paused'
  }
  const fail = async (error: string, extra: Record<string, unknown> = {}): Promise<SendOutcome> => {
    await updateProspect({ status: 'failed', error: error.slice(0, 500), ...extra })
    return 'failed'
  }

  const [{ data: prospect }, { data: campaign }] = await Promise.all([
    db.from('prospects').select('id, name, rating, phone_e164').eq('account_id', accountId).eq('id', slot.prospect_id).maybeSingle(),
    db
      .from('prospect_campaigns')
      .select('id, template_name, template_language, offer')
      .eq('account_id', accountId)
      .eq('id', slot.campaign_id)
      .maybeSingle(),
  ])
  const p = prospect as { id: string; name: string; rating: number | null; phone_e164: string | null } | null
  const c = campaign as { id: string; template_name: string; template_language: string; offer: string } | null
  if (!p?.phone_e164 || !c) return fail('missing_data')

  const { data: template } = await db
    .from('message_templates')
    .select('body_text, buttons, status, category')
    .eq('account_id', accountId)
    .eq('name', c.template_name)
    .eq('language', c.template_language)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const t = template as { body_text: string; buttons: { type: string }[] | null; status: string; category: string } | null
  // Paused, disabled or deleted in Meta since the campaign was created.
  if (!t || t.status?.toUpperCase() !== 'APPROVED') return pauseAndRequeue('template_unavailable')

  const params = buildProspectSendParams(t, {
    id: p.id,
    name: p.name,
    rating: p.rating == null ? null : Number(p.rating),
  })
  if (!params) return fail('missing_rating')

  let resolved: { conversationId: string; contactId: string } | null = null
  let whatsappMessageId: string | null = null
  try {
    resolved = await resolveConversationByPhone(db, accountId, p.phone_e164, p.name)
    const sent = await sendMessageToConversation(db, accountId, {
      conversationId: resolved.conversationId,
      messageType: 'template',
      templateName: c.template_name,
      templateLanguage: c.template_language,
      templateMessageParams: params,
    })
    whatsappMessageId = sent.whatsappMessageId
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const kind = classifySendError(err)
    const ids = resolved ? { contact_id: resolved.contactId, conversation_id: resolved.conversationId } : {}
    console.error(`[prospecting] send failed (${kind.kind}):`, message)
    switch (kind.kind) {
      case 'account':
        return pauseAndRequeue(kind.reason, ids)
      case 'retry':
        await updateProspect({ status: 'approved', ...ids })
        return 'not_due'
      case 'not_on_whatsapp':
        return fail(message, { route: 'calls', call_status: 'pending', ...ids })
      case 'recipient':
        return fail(message, ids)
      case 'unknown': {
        const streak = (s.consecutive_failures ?? 0) + 1
        await updateSettings(db, accountId, { consecutive_failures: streak }, now)
        if (streak >= MAX_CONSECUTIVE_FAILURES) await pause(db, accountId, 'send_errors', now)
        return fail(message, ids)
      }
      case 'delivered':
        break // Meta accepted it; only our own save failed → record as sent.
    }
  }
  if (!resolved) return fail('missing_conversation')

  const { error: sentErr } = await updateProspect({
    status: 'sent',
    sent_at: nowIso,
    whatsapp_message_id: whatsappMessageId,
    contact_id: resolved.contactId,
    conversation_id: resolved.conversationId,
    error: null,
  })
  if (sentErr) console.error('[prospecting] could not mark prospect sent:', sentErr.message)
  if (s.consecutive_failures) await updateSettings(db, accountId, { consecutive_failures: 0 }, now)

  await tagContact(db, {
    accountId,
    contactId: resolved.contactId,
    userId: await resolveAuditUserId(db, accountId),
    tagName: PROSPECT_TAG,
  })
  // The chatbot's context (post-referral.ts loadAdContextText) for when
  // the business answers.
  const { error: attrErr } = await db.from('ad_attributions').insert({
    account_id: accountId,
    contact_id: resolved.contactId,
    conversation_id: resolved.conversationId,
    ad_id: `prospect:${c.id}`,
    headline: `Prospección: ${OFFER_LABEL[c.offer] ?? c.offer}`,
    body: renderTemplateBody(t.body_text, params.body).slice(0, 500),
    source_url: null,
    media_type: 'prospecting',
    ctwa_clid: null,
  })
  if (attrErr) console.error('[prospecting] attribution insert failed:', attrErr.message)
  return 'sent'
}

/** One cron tick: at most one send per account with a running campaign. */
export async function runProspectingTick(
  db: SupabaseClient,
  now: Date,
): Promise<{ accounts: number; sent: number; paused: number; skipped: number }> {
  const { data } = await db.from('prospect_campaigns').select('account_id').eq('status', 'running')
  const accounts = [...new Set(((data ?? []) as { account_id: string }[]).map((r) => r.account_id))]
  const out = { accounts: accounts.length, sent: 0, paused: 0, skipped: 0 }
  for (const accountId of accounts) {
    try {
      const outcome = await sendNextForAccount(db, accountId, now)
      if (outcome === 'sent') out.sent++
      else if (outcome === 'paused') out.paused++
      else out.skipped++
    } catch (err) {
      console.error(`[prospecting] tick failed for account ${accountId}:`, err)
      out.skipped++
    }
  }
  return out
}
