import { supabaseAdmin } from './admin-client'
import { loadAiConfig } from './config'
import { buildConversationContext } from './context'
import { retrieveKnowledge } from './knowledge'
import { generateReply } from './generate'
import { buildSystemPrompt } from './defaults'
import { buildHandoffSummary } from './handoff'
import { logAiUsage } from './usage'
import { latestUserMessage } from './query'
import { BOOK_APPOINTMENT_TOOL, BOOK_APPOINTMENT_TOOL_NAME, parseBookAppointmentArgs } from './appointment-tool'
import { buildAvailabilityPrompt, isSlotAvailable } from './availability'
import { getGoogleCalendarAccess, type GoogleCalendarAccess } from '@/lib/google-calendar/get-access'
import { queryFreeBusy } from '@/lib/google-calendar/google-api'
import { zonedTimeToUtc } from '@/lib/timezone/zoned-time'
import {
  engineSendText,
  engineSendInteractiveButtons,
  loadAccountMetaCredentials,
} from '@/lib/flows/meta-send'
import { APPOINTMENT_CONFIRM_PREFIX, APPOINTMENT_CHANGE_PREFIX } from './appointment-confirmation'
import { sendTypingIndicator } from '@/lib/whatsapp/meta-api'
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit'
import { loadPaymentSettings } from '@/lib/payments/config'
import { loadPriceSettings, shouldIncludeProducts } from '@/lib/prices/config'
import { sendPaymentMethods } from '@/lib/payments/send-methods'
import { handOffPayment } from '@/lib/payments/handoff'
import { looksLikePaymentIntent } from '@/lib/payments/intent'
import { productsPromptText, paymentsPromptText, canBotSendMethods, relevantPaymentForPrompt } from '@/lib/payments/prompt'
import { loadAdContextText } from '@/lib/publicidad/post-referral'
import { askPriceQuestion, handOffPriceQuestion } from '@/lib/prices/question'
import {
  CONFIRM_PRICE_TOOL,
  CONFIRM_PRICE_TOOL_NAME,
  conceptMentionsConflictedProduct,
  parseConfirmPriceArgs,
} from '@/lib/prices/price-tool'
import { SEND_PAYMENT_METHODS_TOOL, SEND_PAYMENT_METHODS_TOOL_NAME, parsePaymentToolArgs } from '@/lib/payments/payment-tool'
import type { AiConfig, ChatMessage, ToolDefinition } from './types'

const AVAILABILITY_WINDOW_DAYS = 7

interface DispatchArgs {
  /** Tenancy key — drives config, contact, and whatsapp_config lookups. */
  accountId: string
  conversationId: string
  contactId: string
  /** The account's WhatsApp config owner, used for the outbound send's
   *  audit columns (mirrors how the flow runner passes it through). */
  configOwnerUserId: string
  /** Meta's wamid of the customer message we're replying to. When set,
   *  a typing indicator (which also marks it read) is shown while the
   *  reply is generated. Optional so older callers keep working. */
  inboundMessageId?: string
}

/**
 * AI auto-reply for a freshly-arrived inbound message.
 *
 * Invoked from the WhatsApp webhook's `after()` block, only when no
 * deterministic flow consumed the message (flows win). Mirrors the flow
 * runner's contract: it owns its try/catch and NEVER throws — a failing
 * or slow LLM call must not affect the webhook's 200 to Meta.
 *
 * Eligibility gates (any → silent no-op):
 *   - AI off / auto-reply disabled for the account
 *   - a human agent is assigned (they own the thread)
 *   - auto-reply was disabled for this conversation (prior handoff)
 *   - the per-conversation reply cap is reached
 *   - there's nothing to reply to
 *
 * The 24h WhatsApp session window is inherently open here — we're
 * reacting to a customer message that just landed — so no separate
 * window check is needed.
 */
export async function dispatchInboundToAiReply(
  args: DispatchArgs,
): Promise<void> {
  const {
    accountId,
    conversationId,
    contactId,
    configOwnerUserId,
    inboundMessageId,
  } = args

  try {
    const db = supabaseAdmin()

    const config = await loadAiConfig(db, accountId)
    if (!config || !config.autoReplyEnabled) return

    // Deterministic, user-configured responders win over the LLM — the
    // caller already excludes messages a Flow consumed. Message-level
    // automations (`new_message_received` / `keyword_match`) are
    // dispatched independently for this same inbound and may send their
    // own reply, so if the account has any active one we stand down to
    // avoid double-texting the customer. (Relationship triggers like
    // `first_inbound_message` don't count — they're not per-message
    // auto-responders.)
    const { data: autoResponders } = await db
      .from('automations')
      .select('id')
      .eq('account_id', accountId)
      .eq('is_active', true)
      .in('trigger_type', ['new_message_received', 'keyword_match'])
      .limit(1)
    if (autoResponders && autoResponders.length > 0) return

    const { data: conv, error: convErr } = await db
      .from('conversations')
      .select('assigned_agent_id, ai_autoreply_disabled, ai_reply_count')
      .eq('id', conversationId)
      .maybeSingle()
    if (convErr || !conv) return
    if (conv.assigned_agent_id) return // a human owns this thread
    if (conv.ai_autoreply_disabled) return // handed off / turned off here
    // Cliente que vuelve tras más de 24 h: la conversación empieza de nuevo,
    // así que el tope de respuestas se reinicia (solo si la IA no está en
    // pausa; eso ya se descartó arriba). El reinicio se guarda en la base
    // porque el cupo atómico de más abajo lee el contador de allí.
    let replyCount: number = conv.ai_reply_count ?? 0
    if (replyCount > 0) {
      const previousAt = await getPreviousInboundAt(db, conversationId)
      if (isNewSession(previousAt, new Date())) {
        const { error: resetErr } = await db
          .from('conversations')
          .update({ ai_reply_count: 0 })
          .eq('id', conversationId)
          .is('ai_autoreply_disabled', false)
        if (resetErr) {
          console.error('[ai auto-reply] no se pudo reiniciar el contador de respuestas:', resetErr)
        } else {
          replyCount = 0
        }
      }
    }
    // Cheap early-out; the authoritative cap check is the atomic claim
    // below (this read can race a concurrent inbound).
    if (replyCount >= config.autoReplyMaxPerConversation) return

    const messages = await buildConversationContext(db, conversationId)
    if (messages.length === 0) return

    // Account-wide throttle on the shared BYO key. The per-conversation
    // cap bounds one thread; this bounds a burst across many threads (a
    // marketing blast landing 200 replies at once) so we never run the
    // owner's key past the provider's rate limit. Over the limit → skip
    // the auto-reply; the inbound still sits in the inbox for a human.
    const acctLimit = checkRateLimit(
      `ai-autoreply:${accountId}`,
      RATE_LIMITS.aiAutoReplyAccount,
    )
    if (!acctLimit.success) {
      console.warn(
        `[ai auto-reply] account ${accountId} hit the per-account rate limit — skipping this inbound.`,
      )
      return
    }

    // Every gate has passed — we're committed to attempting a reply, so
    // show the customer "typing…" (and mark their message read) while the
    // retrieval + LLM round trips run. Meta clears the indicator after
    // 25 s or when our reply lands, whichever is first, so there's
    // nothing to undo on the handoff / no-text path. Strictly
    // best-effort: a failed indicator must never cost us the reply.
    if (inboundMessageId) {
      await showTypingIndicator(db, accountId, inboundMessageId)
    }

    // Ground the reply in the account's knowledge base (best-effort).
    const knowledge = await retrieveKnowledge(
      db,
      accountId,
      config,
      latestUserMessage(messages),
    )

    // RQ2026-1002 Fase D: only accounts with Google Calendar connected
    // get the booking tool/availability text — wrapped in its own
    // try/catch so a Google hiccup (expired refresh token, a transient
    // API error) degrades to "no booking capability this turn" instead
    // of blocking the ordinary text reply every other account relies on.
    let googleAccess: GoogleCalendarAccess | null = null
    let availabilityText: string | undefined
    try {
      googleAccess = await getGoogleCalendarAccess(db, accountId)
      if (googleAccess) {
        const now = new Date()
        const windowEnd = new Date(now.getTime() + AVAILABILITY_WINDOW_DAYS * 86_400_000)
        const busy = await queryFreeBusy({
          accessToken: googleAccess.accessToken,
          calendarId: googleAccess.calendarId,
          timeMinIso: now.toISOString(),
          timeMaxIso: windowEnd.toISOString(),
        })
        availabilityText = buildAvailabilityPrompt(
          {
            timezone: googleAccess.timezone,
            workDays: googleAccess.workDays,
            openTime: googleAccess.openTime,
            closeTime: googleAccess.closeTime,
            slotDurationMinutes: googleAccess.slotDurationMinutes,
          },
          busy,
          now,
          AVAILABILITY_WINDOW_DAYS,
        )
      }
    } catch (err) {
      console.warn('[ai auto-reply] Google Calendar availability check failed (continuing without booking):', err)
      googleAccess = null
      availabilityText = undefined
    }

    // Cobros y Productos (precios oficiales) — each best-effort: a failure
    // here degrades to "no payment capability / no products this turn".
    let paymentSettings: Awaited<ReturnType<typeof loadPaymentSettings>> = null
    let paymentsText: string | undefined
    try {
      paymentSettings = await loadPaymentSettings(db, accountId)
      if (paymentSettings) {
        const { data: currentPayment } = await db
          .from('payments')
          .select('status, amount, expected_amount, method_kind, updated_at, decided_at')
          .eq('conversation_id', conversationId)
          .in('status', ['awaiting_voucher', 'in_review', 'confirmed', 'not_received'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        paymentsText = paymentsPromptText({ settings: paymentSettings, currentPayment: relevantPaymentForPrompt(currentPayment ?? null) })
      }
    } catch (err) {
      console.error('[payments] no se pudo cargar la configuración de cobros', err)
      paymentSettings = null
      paymentsText = undefined
    }
    const canSendPaymentMethods = canBotSendMethods(paymentSettings)

    // La lista de productos entra al prompt si la cuenta activó "usar Productos"
    // o si Cobros está activo. Sin fila de precios y sin Cobros, el prompt no cambia.
    let priceSettings: Awaited<ReturnType<typeof loadPriceSettings>> = null
    try {
      priceSettings = await loadPriceSettings(db, accountId)
    } catch (err) {
      console.error('[prices] no se pudo cargar la configuración de precios', err)
    }
    // Productos con precio en conflicto: el bot no los dice, pide confirmarlos.
    // Se cargan ANTES de armar la lista de productos para listarlos sin precio.
    let priceConflictNames: string[] = []
    if (priceSettings?.verify_prices && shouldIncludeProducts(priceSettings, paymentSettings?.enabled === true)) {
      try {
        const { data: conflicts } = await db
          .from('price_conflicts')
          .select('product_name')
          .eq('account_id', accountId)
          .eq('status', 'open')
          .limit(50)
        priceConflictNames = ((conflicts ?? []) as { product_name: string }[]).map((c) => c.product_name)
      } catch (err) {
        console.error('[prices] no se pudieron cargar los conflictos de precio', err)
      }
    }
    let productsText: string | undefined
    if (shouldIncludeProducts(priceSettings, paymentSettings?.enabled === true)) {
      try {
        const { data: products } = await db
          .from('products')
          .select('name, price, currency, description')
          .eq('account_id', accountId)
          .eq('active', true)
          .order('name', { ascending: true })
          .limit(50)
        productsText = productsPromptText(
          (products ?? []).map((p: { name: string; price: number | string | null; currency: string; description: string | null }) => ({
            ...p,
            price: p.price == null ? null : Number(p.price),
          })),
          priceConflictNames,
        )
      } catch (err) {
        console.error('[payments] no se pudieron cargar los productos', err)
      }
    }

    const canConfirmPrice = !!productsText && priceConflictNames.length > 0

    // The ad or post this customer came from, if any — never throws.
    const adContextText = await loadAdContextText(db, conversationId)

    const systemPrompt = buildSystemPrompt({
      adContextText,
      userPrompt: config.systemPrompt,
      mode: 'auto_reply',
      knowledge,
      availabilityText,
      productsText,
      paymentsText,
      priceConflictNames: canConfirmPrice ? priceConflictNames : undefined,
    })

    const tools: ToolDefinition[] = []
    if (googleAccess) tools.push(BOOK_APPOINTMENT_TOOL)
    if (canSendPaymentMethods) tools.push(SEND_PAYMENT_METHODS_TOOL)
    if (canConfirmPrice) tools.push(CONFIRM_PRICE_TOOL)

    const { text, handoff, usage, toolCall } = await generateReply({
      config,
      systemPrompt,
      messages,
      tools: tools.length > 0 ? tools : undefined,
    })

    // Record token spend on the account's BYO key. Fire-and-forget so it
    // never adds latency to the customer-facing send: `logAiUsage`
    // swallows its own errors, so the floating promise can't reject.
    // Logged regardless of handoff — the provider call happened either
    // way.
    void logAiUsage(db, {
      accountId,
      conversationId,
      mode: 'auto_reply',
      provider: config.provider,
      model: config.model,
      usage,
    })

    if (handoff) {
      // The model explicitly asked for a human — free, no reply slot
      // spent, unaffected by the gates below.
      if (
        paymentSettings &&
        !canSendPaymentMethods &&
        looksLikePaymentIntent(latestUserMessage(messages))
      ) {
        // The customer wants to pay and the bot cannot send the methods:
        // tell them an advisor is coming, assign and notify the approvers.
        await handOffPayment(db, {
          accountId,
          conversationId,
          contactId,
          userId: configOwnerUserId,
          settings: paymentSettings,
        })
        return
      }
      await pauseAndHandOff(db, conversationId, config, messages, replyCount)
      return
    }

    // From here, the turn is either a booking proposal (toolCall set,
    // text === '') or a normal reply (text non-empty) — both are ways
    // this turn actually reaches the customer, so both must respect the
    // same anti-staleness check and the same per-conversation reply cap,
    // sharing a single slot claimed once, right here (review finding
    // I3 — previously only the plain-text send path below was gated,
    // so a conversation could loop through unlimited proposals with no
    // rate ceiling and no staleness check).
    if (
      inboundMessageId &&
      (await hasNewerInbound(db, conversationId, inboundMessageId))
    ) {
      return
    }

    // Atomically claim a reply slot: the cap check + increment happen in
    // one UPDATE, so concurrent inbounds can never overshoot the cap. If
    // another inbound just took the last slot, `claimed` is false and we
    // skip the send. (We consume a slot slightly before the send lands —
    // fail-safe: under-reply rather than over-reply.)
    const { data: claimed, error: claimErr } = await db.rpc(
      'claim_ai_reply_slot',
      {
        conversation_id: conversationId,
        max_replies: config.autoReplyMaxPerConversation,
      },
    )
    if (claimErr) {
      // A real error here (vs. losing the cap race) is almost always a
      // deploy issue — e.g. `claim_ai_reply_slot` not EXECUTE-able by the
      // service role, or the migration not applied. Log it loudly: a
      // silent return makes "auto-reply never fires" undiagnosable.
      console.error('[ai auto-reply] claim_ai_reply_slot failed:', claimErr)
      return
    }
    if (claimed !== true) return

    if (toolCall?.name === BOOK_APPOINTMENT_TOOL_NAME && googleAccess) {
      const proposed = await tryProposeAppointment({
        db,
        accountId,
        conversationId,
        contactId,
        configOwnerUserId,
        access: googleAccess,
        rawArgs: toolCall.arguments,
      })
      // Success: the confirm/change buttons are already on their way to
      // the customer — this turn is done. Failure (malformed args, slot
      // no longer available, WhatsApp send error) means a reply slot
      // was spent but nothing was sent — a tool-call turn's text is
      // always empty, so there's nothing left to say; hand the thread
      // off to a human instead of leaving the customer unanswered.
      if (proposed) return
      await pauseAndHandOff(db, conversationId, config, messages, replyCount)
      return
    }

    if (toolCall?.name === SEND_PAYMENT_METHODS_TOOL_NAME && canSendPaymentMethods && paymentSettings) {
      const parsed = parsePaymentToolArgs(toolCall.arguments)
      // Un producto con precio en conflicto no se cobra con un monto que podría ser incorrecto:
      // se envían los métodos sin monto y el equipo confirma.
      if (
        parsed.amount != null &&
        priceConflictNames.length > 0 &&
        conceptMentionsConflictedProduct(parsed.concept, priceConflictNames)
      ) {
        parsed.amount = null
      }
      const sent = await sendPaymentMethods(db, {
        accountId,
        conversationId,
        contactId,
        userId: configOwnerUserId,
        settings: paymentSettings,
        ...parsed,
      })
      if (sent) return
      await handOffPayment(db, {
        accountId,
        conversationId,
        contactId,
        userId: configOwnerUserId,
        settings: paymentSettings,
      })
      return
    }

    if (toolCall?.name === CONFIRM_PRICE_TOOL_NAME && canConfirmPrice && priceSettings) {
      const parsed = parseConfirmPriceArgs(toolCall.arguments)
      const asked = parsed
        ? await askPriceQuestion(db, {
            accountId,
            conversationId,
            contactId,
            userId: configOwnerUserId,
            productName: parsed.product,
            settings: priceSettings,
          })
        : false
      if (asked) return
      await handOffPriceQuestion(db, {
        accountId,
        conversationId,
        contactId,
        productName: parsed?.product ?? priceConflictNames[0] ?? '',
        userId: configOwnerUserId,
      })
      return
    }

    if (!text) return

    await engineSendText({
      accountId,
      userId: configOwnerUserId,
      conversationId,
      contactId,
      text,
      aiGenerated: true,
    })
  } catch (err) {
    console.error('[ai auto-reply] dispatch failed:', err)
  }
}

/**
 * Stop auto-replying on this thread and hand it to a human: (a) pause
 * the bot (sticky until re-enabled), (b) route to the configured
 * handoff agent — null leaves it in the shared queue — and (c) leave a
 * short internal note so whoever picks it up has context. Assigning
 * fires the `on_conversation_assigned` trigger, which notifies the agent.
 */
async function pauseAndHandOff(
  db: ReturnType<typeof supabaseAdmin>,
  conversationId: string,
  config: AiConfig,
  messages: ChatMessage[],
  replyCount: number,
): Promise<void> {
  const summary = buildHandoffSummary({ messages, replyCount })
  await db
    .from('conversations')
    .update({ ai_autoreply_disabled: true, ai_handoff_summary: summary })
    .eq('id', conversationId)
  // Only set the assignee when a target is configured AND the thread
  // isn't already owned — never stomp an existing human assignment.
  if (config.handoffAgentId) {
    await db
      .from('conversations')
      .update({ assigned_agent_id: config.handoffAgentId })
      .eq('id', conversationId)
      .is('assigned_agent_id', null)
  }
}

/**
 * Validate the model's `book_appointment` tool call, re-check the slot
 * against live freebusy (anti-race — the system prompt's availability
 * text could be a few seconds stale), store the proposal as the
 * conversation's `pending_appointment` draft, and send the WhatsApp
 * confirm/change buttons. Returns false (never throws) on anything
 * that didn't work out — the caller treats that as "couldn't propose
 * this turn" and falls through to its own handoff path.
 */
async function tryProposeAppointment(args: {
  db: ReturnType<typeof supabaseAdmin>
  accountId: string
  conversationId: string
  contactId: string
  configOwnerUserId: string
  access: GoogleCalendarAccess
  rawArgs: Record<string, unknown>
}): Promise<boolean> {
  const { db, accountId, conversationId, contactId, configOwnerUserId, access, rawArgs } = args
  try {
    const parsed = parseBookAppointmentArgs(rawArgs)
    if (!parsed) return false

    const startIso = zonedTimeToUtc(parsed.date, parsed.time, access.timezone).toISOString()
    const endIso = new Date(
      new Date(startIso).getTime() + access.slotDurationMinutes * 60_000,
    ).toISOString()

    const now = new Date()
    const busy = await queryFreeBusy({
      accessToken: access.accessToken,
      calendarId: access.calendarId,
      timeMinIso: startIso,
      timeMaxIso: endIso,
    })
    const available = isSlotAvailable(
      {
        timezone: access.timezone,
        workDays: access.workDays,
        openTime: access.openTime,
        closeTime: access.closeTime,
        slotDurationMinutes: access.slotDurationMinutes,
      },
      busy,
      startIso,
      endIso,
      now,
    )
    if (!available) return false

    // A fresh nonce per proposal — embedded in the button ids below and
    // matched atomically in appointment-confirmation.ts. This is what
    // makes a stale/overwritten draft or a double-delivered tap a safe
    // no-op instead of confirming whatever draft happens to be pending
    // (review findings I1/I8).
    const nonce = crypto.randomUUID()
    const { error: updateErr } = await db
      .from('conversations')
      .update({
        pending_appointment: {
          id: nonce,
          clientName: parsed.clientName,
          clientEmail: parsed.clientEmail,
          reason: parsed.reason,
          startIso,
          endIso,
          createdAt: now.toISOString(),
        },
      })
      .eq('id', conversationId)
    if (updateErr) {
      console.error('[ai auto-reply] failed to store pending appointment:', updateErr)
      return false
    }

    const when = new Intl.DateTimeFormat('es', {
      timeZone: access.timezone,
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(new Date(startIso))
    try {
      // engineSendInteractiveButtons (not the raw WhatsApp sender) so
      // this proposal is persisted to `messages` like every other bot
      // send — it shows in the inbox, the model sees its own prior
      // proposal on the next turn, and it gets the same phone-variant
      // retry + WA-business-id fallback as a normal reply (review
      // finding I2).
      await engineSendInteractiveButtons({
        accountId,
        userId: configOwnerUserId,
        conversationId,
        contactId,
        bodyText: `Propongo tu cita para el ${when}. ¿Confirmas?`,
        buttons: [
          { id: `${APPOINTMENT_CONFIRM_PREFIX}${nonce}`, title: 'Confirmar asistencia' },
          { id: `${APPOINTMENT_CHANGE_PREFIX}${nonce}`, title: 'Cambiar datos' },
        ],
      })
    } catch (err) {
      console.error('[ai auto-reply] failed to send appointment confirm buttons:', err)
      // Clear the half-set draft — the customer never actually saw a
      // proposal, so a later attempt shouldn't be blocked by it.
      await db.from('conversations').update({ pending_appointment: null }).eq('id', conversationId)
      return false
    }

    return true
  } catch (err) {
    console.error('[ai auto-reply] tryProposeAppointment failed:', err)
    return false
  }
}

const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * ¿El cliente vuelve tras más de 24 h de silencio? `previousInboundAt` es el
 * mensaje del cliente ANTERIOR al actual; null = primera vez → false.
 */
export function isNewSession(previousInboundAt: string | null, now: Date): boolean {
  if (!previousInboundAt) return false
  const prev = new Date(previousInboundAt).getTime()
  if (Number.isNaN(prev)) return false
  return now.getTime() - prev > SESSION_WINDOW_MS
}

/**
 * Fecha del mensaje del cliente anterior al actual (el penúltimo inbound).
 * No se usa conversations.last_inbound_at: el disparador de la 059 ya lo
 * actualizó con el mensaje actual cuando corre el auto-reply.
 */
async function getPreviousInboundAt(
  db: ReturnType<typeof supabaseAdmin>,
  conversationId: string,
): Promise<string | null> {
  try {
    const { data, error } = await db
      .from('messages')
      .select('message_id, created_at')
      .eq('conversation_id', conversationId)
      .eq('sender_type', 'customer')
      .order('created_at', { ascending: false })
      .limit(2)
    if (error || !data || data.length < 2) return null
    return (data[1] as { created_at: string | null }).created_at ?? null
  } catch (err) {
    console.error('[ai auto-reply] no se pudo leer el mensaje anterior del cliente:', err)
    return null
  }
}

async function hasNewerInbound(
  db: ReturnType<typeof supabaseAdmin>,
  conversationId: string,
  inboundMessageId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('messages')
    .select('message_id')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(1)
  if (error || !data || data.length === 0) return false
  return data[0].message_id !== inboundMessageId
}

/**
 * Best-effort "typing…" for the inbound we're about to answer. Swallows
 * every failure (no WhatsApp config, bad token, Meta 4xx) with a warning
 * — the indicator is cosmetic, the reply is not.
 */
async function showTypingIndicator(
  db: ReturnType<typeof supabaseAdmin>,
  accountId: string,
  inboundMessageId: string,
): Promise<void> {
  try {
    const { phoneNumberId, accessToken } = await loadAccountMetaCredentials(
      db,
      accountId,
    )
    await sendTypingIndicator({
      phoneNumberId,
      accessToken,
      messageId: inboundMessageId,
    })
  } catch (err) {
    console.warn('[ai auto-reply] typing indicator failed (continuing):', err)
  }
}
