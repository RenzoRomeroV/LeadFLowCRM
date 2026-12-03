import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { AiConfig } from './types'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

// Shared, hoisted mock state so the module mocks can close over it.
const h = vi.hoisted(() => ({
  loadAiConfig: vi.fn(),
  buildConversationContext: vi.fn(),
  retrieveKnowledge: vi.fn(),
  generateReply: vi.fn(),
  engineSendText: vi.fn(),
  engineSendInteractiveButtons: vi.fn(),
  loadAccountMetaCredentials: vi.fn(),
  sendTypingIndicator: vi.fn(),
  getGoogleCalendarAccess: vi.fn(),
  queryFreeBusy: vi.fn(),
  isSlotAvailable: vi.fn(),
  buildAvailabilityPrompt: vi.fn(),
  loadPaymentSettings: vi.fn(),
  loadPriceSettings: vi.fn(),
  sendPaymentMethods: vi.fn(),
  handOffPayment: vi.fn(),
  askPriceQuestion: vi.fn(),
  handOffPriceQuestion: vi.fn(),
  state: {
    openConflicts: [] as { product_name: string }[],
    products: [] as Record<string, unknown>[],
    currentPayment: null as Record<string, unknown> | null,
    conv: null as Record<string, unknown> | null,
    autoResponders: [] as { id: string }[],
    claim: true as boolean,
    updatePayload: null as Record<string, unknown> | null,
    updates: [] as { payload: Record<string, unknown>; isNull: string[] }[],
    rpcCalls: [] as { name: string; args: unknown }[],
    latestInbound: [] as { message_id: string; created_at?: string }[],
    conversationUpdates: [] as Record<string, unknown>[],
  },
}))

vi.mock('./config', () => ({ loadAiConfig: h.loadAiConfig }))
vi.mock('./context', () => ({ buildConversationContext: h.buildConversationContext }))
vi.mock('./knowledge', () => ({ retrieveKnowledge: h.retrieveKnowledge }))
vi.mock('./generate', () => ({ generateReply: h.generateReply }))
vi.mock('@/lib/flows/meta-send', () => ({
  engineSendText: h.engineSendText,
  engineSendInteractiveButtons: h.engineSendInteractiveButtons,
  loadAccountMetaCredentials: h.loadAccountMetaCredentials,
}))
vi.mock('@/lib/whatsapp/meta-api', () => ({
  sendTypingIndicator: h.sendTypingIndicator,
}))
vi.mock('@/lib/google-calendar/get-access', () => ({
  getGoogleCalendarAccess: h.getGoogleCalendarAccess,
}))
vi.mock('@/lib/google-calendar/google-api', () => ({
  queryFreeBusy: h.queryFreeBusy,
}))
vi.mock('./availability', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./availability')>()
  return {
    ...actual,
    isSlotAvailable: h.isSlotAvailable,
    buildAvailabilityPrompt: h.buildAvailabilityPrompt,
  }
})
vi.mock('@/lib/payments/config', () => ({ loadPaymentSettings: h.loadPaymentSettings }))
vi.mock('@/lib/prices/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/prices/config')>()),
  loadPriceSettings: h.loadPriceSettings,
}))
vi.mock('@/lib/payments/send-methods', () => ({ sendPaymentMethods: h.sendPaymentMethods }))
vi.mock('@/lib/payments/handoff', () => ({ handOffPayment: h.handOffPayment }))
vi.mock('@/lib/prices/question', () => ({
  askPriceQuestion: h.askPriceQuestion,
  handOffPriceQuestion: h.handOffPriceQuestion,
}))
vi.mock('./admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'automations') {
        // .select().eq().eq().in().limit() → active auto-responders
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          limit: () =>
            Promise.resolve({ data: h.state.autoResponders, error: null }),
        }
        return chain
      }
      if (table === 'messages') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () =>
            Promise.resolve({ data: h.state.latestInbound, error: null }),
        }
        return chain
      }
      if (table === 'products') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => Promise.resolve({ data: h.state.products, error: null }),
        }
        return chain
      }
      if (table === 'price_conflicts') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          limit: () => Promise.resolve({ data: h.state.openConflicts, error: null }),
        }
        return chain
      }
      if (table === 'payments') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => Promise.resolve({ data: h.state.currentPayment, error: null }),
        }
        return chain
      }
      if (table === 'contacts') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: () => Promise.resolve({ data: { phone: '+51999999999' }, error: null }),
        }
        return chain
      }
      // conversations
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: h.state.conv, error: null }),
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          h.state.updatePayload = { ...h.state.updatePayload, ...payload }
          h.state.conversationUpdates.push(payload)
          const record = { payload, isNull: [] as string[] }
          h.state.updates.push(record)
          const result = Promise.resolve({ error: null })
          const filter = Object.assign(result, {
            is: (column: string) => {
              record.isNull.push(column)
              return result
            },
          })
          return { eq: () => filter }
        },
      }
    },
    rpc: (name: string, args: unknown) => {
      h.state.rpcCalls.push({ name, args })
      return Promise.resolve({ data: h.state.claim, error: null })
    },
  }),
}))

import { dispatchInboundToAiReply, isNewSession } from './auto-reply'

const ARGS = {
  accountId: 'acct-1',
  conversationId: 'conv-1',
  contactId: 'contact-1',
  configOwnerUserId: 'user-1',
  inboundMessageId: 'wamid.inbound-1',
}

function aiConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    provider: 'openai',
    model: 'gpt-test',
    baseUrl: null,
    apiKey: 'sk-test',
    systemPrompt: null,
    isActive: true,
    autoReplyEnabled: true,
    autoReplyMaxPerConversation: 3,
    handoffAgentId: null,
    embeddingsApiKey: null,
    ...overrides,
  }
}

beforeEach(() => {
  // The account-wide throttle (30/min) is process-global; the suite now runs more dispatches than that.
  __resetRateLimitForTests()
  h.state.conv = {
    assigned_agent_id: null,
    ai_autoreply_disabled: false,
    ai_reply_count: 0,
  }
  h.state.autoResponders = []
  h.state.claim = true
  h.state.updatePayload = null
  h.state.updates = []
  h.state.rpcCalls = []
  h.state.latestInbound = [{ message_id: 'wamid.inbound-1' }]
  h.state.conversationUpdates = []
  h.state.products = []
  h.state.currentPayment = null
  h.state.openConflicts = []
  h.askPriceQuestion.mockResolvedValue(true)
  h.loadPaymentSettings.mockResolvedValue(null)
  h.loadPriceSettings.mockResolvedValue(null)
  h.sendPaymentMethods.mockResolvedValue(true)
  h.handOffPayment.mockResolvedValue(undefined)
  h.loadAiConfig.mockResolvedValue(aiConfig())
  h.buildConversationContext.mockResolvedValue([{ role: 'user', content: 'hi' }])
  h.retrieveKnowledge.mockResolvedValue([])
  h.generateReply.mockResolvedValue({ text: 'Hello!', handoff: false })
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'm1' })
  h.engineSendInteractiveButtons.mockResolvedValue({ whatsapp_message_id: 'm2' })
  h.loadAccountMetaCredentials.mockResolvedValue({
    phoneNumberId: 'pn-1',
    accessToken: 'tok',
  })
  h.sendTypingIndicator.mockResolvedValue(undefined)
  // No Google Calendar connection by default — existing tests exercise
  // the plain-text reply path only.
  h.getGoogleCalendarAccess.mockResolvedValue(null)
  h.queryFreeBusy.mockResolvedValue([])
  h.isSlotAvailable.mockReturnValue(true)
  h.buildAvailabilityPrompt.mockReturnValue('')
})

const GOOGLE_ACCESS = {
  accessToken: 'g-access-tok',
  calendarId: 'primary',
  timezone: 'America/Lima',
  workDays: [0, 1, 2, 3, 4],
  openTime: '09:00',
  closeTime: '18:00',
  slotDurationMinutes: 30,
}

const BOOK_TOOL_CALL = {
  name: 'book_appointment',
  arguments: {
    client_name: 'Juana',
    client_email: 'juana@example.com',
    date: '2026-06-15',
    time: '10:00',
    reason: 'Consulta',
  },
}

describe('dispatchInboundToAiReply — eligibility gates', () => {
  it('claims a slot and sends on the happy path', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.rpcCalls).toEqual([
      {
        name: 'claim_ai_reply_slot',
        args: { conversation_id: 'conv-1', max_replies: 3 },
      },
    ])
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-1', text: 'Hello!' }),
    )
  })

  it('grounds the reply in retrieved knowledge', async () => {
    h.retrieveKnowledge.mockResolvedValue(['Returns accepted within 30 days.'])
    await dispatchInboundToAiReply(ARGS)
    expect(h.retrieveKnowledge).toHaveBeenCalled()
    const systemPrompt = h.generateReply.mock.calls[0][0].systemPrompt as string
    expect(systemPrompt).toContain('Returns accepted within 30 days.')
  })

  it('stands down when an active message-level automation exists', async () => {
    h.state.autoResponders = [{ id: 'auto-1' }]
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
  })

  it('does not send when the atomic slot claim loses the race', async () => {
    h.state.claim = false
    await dispatchInboundToAiReply(ARGS)
    // It still attempts the claim, but the send is skipped.
    expect(h.state.rpcCalls).toHaveLength(1)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when the slot claim is refused after a human takeover', async () => {
    h.state.claim = false
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).toHaveBeenCalledTimes(1)
    expect(h.state.rpcCalls).toHaveLength(1)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('leaves the reply to the newer run when another inbound arrived', async () => {
    h.state.latestInbound = [{ message_id: 'wamid.inbound-2' }]
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.rpcCalls).toHaveLength(0)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('replies when the triggering inbound is still the latest', async () => {
    h.state.latestInbound = [{ message_id: 'wamid.inbound-1' }]
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('skips when AI is off / not configured', async () => {
    h.loadAiConfig.mockResolvedValue(null)
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when auto-reply is disabled for the account', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ autoReplyEnabled: false }))
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when a human agent is assigned', async () => {
    h.state.conv = {
      assigned_agent_id: 'agent-9',
      ai_autoreply_disabled: false,
      ai_reply_count: 0,
    }
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
  })

  it('skips when auto-reply was disabled on this conversation', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: true,
      ai_reply_count: 0,
    }
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when the per-conversation cap is reached', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: false,
      ai_reply_count: 3,
    }
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('skips when there is nothing to reply to', async () => {
    h.buildConversationContext.mockResolvedValue([])
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).not.toHaveBeenCalled()
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
  })
})

describe('isNewSession', () => {
  const now = new Date('2026-11-29T12:00:00Z')
  it('is false for the very first message (no previous inbound)', () => {
    expect(isNewSession(null, now)).toBe(false)
  })
  it('is true only when the previous inbound is more than 24 h old', () => {
    expect(isNewSession('2026-11-26T12:00:00Z', now)).toBe(true)
    expect(isNewSession('2026-11-28T11:59:00Z', now)).toBe(true)
    expect(isNewSession('2026-11-28T12:01:00Z', now)).toBe(false)
    expect(isNewSession('2026-11-29T11:00:00Z', now)).toBe(false)
  })
  it('is false for an unparseable date', () => {
    expect(isNewSession('garbage', now)).toBe(false)
  })
})

describe('dispatchInboundToAiReply — el cliente vuelve tras 24 h', () => {
  const threeDaysAgo = () => new Date(Date.now() - 3 * 86_400_000).toISOString()
  const twoHoursAgo = () => new Date(Date.now() - 2 * 3_600_000).toISOString()
  const exhausted = (disabled = false) => ({
    assigned_agent_id: null,
    ai_autoreply_disabled: disabled,
    ai_reply_count: 3,
  })

  it('resets the counter and replies when the customer returns after 3 days', async () => {
    h.state.conv = exhausted()
    h.state.latestInbound = [
      { message_id: 'wamid.inbound-1', created_at: new Date().toISOString() },
      { message_id: 'wamid.old', created_at: threeDaysAgo() },
    ]
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.conversationUpdates).toContainEqual({ ai_reply_count: 0 })
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('does not reset when the previous message is recent (cap still applies)', async () => {
    h.state.conv = exhausted()
    h.state.latestInbound = [
      { message_id: 'wamid.inbound-1', created_at: new Date().toISOString() },
      { message_id: 'wamid.old', created_at: twoHoursAgo() },
    ]
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.conversationUpdates).not.toContainEqual({ ai_reply_count: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('does not reset or reply when the AI is paused on the conversation', async () => {
    h.state.conv = exhausted(true)
    h.state.latestInbound = [
      { message_id: 'wamid.inbound-1', created_at: new Date().toISOString() },
      { message_id: 'wamid.old', created_at: threeDaysAgo() },
    ]
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.conversationUpdates).not.toContainEqual({ ai_reply_count: 0 })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })
})

describe('dispatchInboundToAiReply — typing indicator (#527)', () => {
  it('shows "typing…" on the inbound wamid before calling the LLM', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(h.loadAccountMetaCredentials).toHaveBeenCalledWith(
      expect.anything(),
      'acct-1',
    )
    expect(h.sendTypingIndicator).toHaveBeenCalledTimes(1)
    expect(h.sendTypingIndicator).toHaveBeenCalledWith({
      phoneNumberId: 'pn-1',
      accessToken: 'tok',
      messageId: 'wamid.inbound-1',
    })
    // Ordering: the indicator goes out while the customer waits on the
    // model, not after the reply is already generated.
    const typingOrder = h.sendTypingIndicator.mock.invocationCallOrder[0]
    const llmOrder = h.generateReply.mock.invocationCallOrder[0]
    expect(typingOrder).toBeLessThan(llmOrder)
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('still sends the reply when the indicator request fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.sendTypingIndicator.mockRejectedValue(new Error('Meta API error: 400'))
    await dispatchInboundToAiReply(ARGS)
    expect(h.generateReply).toHaveBeenCalledTimes(1)
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-1', text: 'Hello!' }),
    )
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('typing indicator failed'),
      expect.any(Error),
    )
    warn.mockRestore()
  })

  it('still sends the reply when the WhatsApp credentials cannot be loaded', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.loadAccountMetaCredentials.mockRejectedValue(
      new Error('WhatsApp not configured for this account'),
    )
    await dispatchInboundToAiReply(ARGS)
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('skips the indicator when no inbound wamid is supplied', async () => {
    const { inboundMessageId: _omit, ...legacyArgs } = ARGS
    void _omit
    await dispatchInboundToAiReply(legacyArgs)
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
    expect(h.loadAccountMetaCredentials).not.toHaveBeenCalled()
    expect(h.engineSendText).toHaveBeenCalledTimes(1)
  })

  it('does not fire when a gate short-circuits before the LLM', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ autoReplyEnabled: false }))
    await dispatchInboundToAiReply(ARGS)
    expect(h.sendTypingIndicator).not.toHaveBeenCalled()
    expect(h.loadAccountMetaCredentials).not.toHaveBeenCalled()
  })
})

describe('dispatchInboundToAiReply — handoff', () => {
  it('disables auto-reply, writes a summary, and does not send on handoff', async () => {
    h.generateReply.mockResolvedValue({ text: '', handoff: true })
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendText).not.toHaveBeenCalled()
    expect(h.state.rpcCalls).toHaveLength(0)
    expect(h.state.updatePayload).toMatchObject({ ai_autoreply_disabled: true })
    expect(h.state.updatePayload?.ai_handoff_summary).toContain(
      'AI agent handed off',
    )
    // No handoff target configured → conversation left unassigned.
    expect(h.state.updatePayload).not.toHaveProperty('assigned_agent_id')
  })

  it('routes to the configured handoff agent on handoff', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ handoffAgentId: 'agent-7' }))
    h.generateReply.mockResolvedValue({ text: '', handoff: true })
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.updatePayload).toMatchObject({
      ai_autoreply_disabled: true,
      assigned_agent_id: 'agent-7',
    })
  })

  it('assigns the handoff agent only while the thread is still unassigned', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ handoffAgentId: 'agent-7' }))
    h.generateReply.mockResolvedValue({ text: '', handoff: true })
    await dispatchInboundToAiReply(ARGS)
    const pause = h.state.updates.find((u) => 'ai_autoreply_disabled' in u.payload)
    const assign = h.state.updates.find((u) => 'assigned_agent_id' in u.payload)
    expect(pause?.payload).not.toHaveProperty('assigned_agent_id')
    expect(pause?.isNull).toEqual([])
    expect(assign?.payload).toEqual({ assigned_agent_id: 'agent-7' })
    expect(assign?.isNull).toEqual(['assigned_agent_id'])
  })
})

describe('dispatchInboundToAiReply — appointment proposal (RQ2026-1002 Fase D review fixes)', () => {
  beforeEach(() => {
    h.getGoogleCalendarAccess.mockResolvedValue(GOOGLE_ACCESS)
    h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: BOOK_TOOL_CALL })
  })

  it('sends the proposal via engineSendInteractiveButtons, not the raw WhatsApp sender (I2)', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendInteractiveButtons).toHaveBeenCalledTimes(1)
    const call = h.engineSendInteractiveButtons.mock.calls[0][0]
    expect(call.conversationId).toBe('conv-1')
    expect(call.contactId).toBe('contact-1')
    expect(call.buttons).toHaveLength(2)
    expect(call.buttons[0].id).toMatch(/^appointment_confirm:.+/)
    expect(call.buttons[1].id).toMatch(/^appointment_change:.+/)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('stores a per-proposal nonce matching the button ids on the conversation draft', async () => {
    await dispatchInboundToAiReply(ARGS)
    const draftUpdate = h.state.conversationUpdates.find((u) => 'pending_appointment' in u)
    const draft = draftUpdate?.pending_appointment as { id: string }
    const call = h.engineSendInteractiveButtons.mock.calls[0][0]
    expect(call.buttons[0].id).toBe(`appointment_confirm:${draft.id}`)
    expect(call.buttons[1].id).toBe(`appointment_change:${draft.id}`)
  })

  it('claims a reply slot before proposing, sharing the cap with plain-text replies (I3)', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(h.state.rpcCalls).toEqual([
      { name: 'claim_ai_reply_slot', args: { conversation_id: 'conv-1', max_replies: 3 } },
    ])
  })

  it('does not propose when the slot claim loses the race (I3)', async () => {
    h.state.claim = false
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendInteractiveButtons).not.toHaveBeenCalled()
  })

  it('does not propose when a newer customer message has already arrived (I3)', async () => {
    h.state.latestInbound = [{ message_id: 'wamid.inbound-2' }]
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendInteractiveButtons).not.toHaveBeenCalled()
    expect(h.state.rpcCalls).toHaveLength(0)
  })

  it('hands off to a human when the slot is no longer available, without a second slot claim', async () => {
    h.isSlotAvailable.mockReturnValue(false)
    await dispatchInboundToAiReply(ARGS)
    expect(h.engineSendInteractiveButtons).not.toHaveBeenCalled()
    expect(h.state.rpcCalls).toHaveLength(1)
    expect(h.state.updatePayload).toMatchObject({ ai_autoreply_disabled: true })
  })
})

describe('dispatchInboundToAiReply — cobros (payment tool)', () => {
  const SETTINGS = {
    enabled: true,
    bot_sends_methods: true,
    methods: [{ id: 'm1', kind: 'yape', phone: '999', holder_name: 'Ana', qr_image_path: null }],
  }
  const PAY_CALL = { name: 'send_payment_methods', arguments: { amount: 150, concept: 'Corte', method: 'yape' } }

  function toolNames(): string[] {
    const tools = h.generateReply.mock.calls[0][0].tools as { name: string }[] | undefined
    return (tools ?? []).map((t) => t.name)
  }

  it('passes send_payment_methods only when payments and bot_sends_methods are on', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(toolNames()).toEqual([])

    h.generateReply.mockClear()
    h.loadPaymentSettings.mockResolvedValue({ ...SETTINGS, bot_sends_methods: false })
    await dispatchInboundToAiReply(ARGS)
    expect(toolNames()).toEqual([])

    h.generateReply.mockClear()
    h.loadPaymentSettings.mockResolvedValue({ ...SETTINGS, methods: [] })
    await dispatchInboundToAiReply(ARGS)
    expect(toolNames()).toEqual([])

    h.generateReply.mockClear()
    h.loadPaymentSettings.mockResolvedValue(SETTINGS)
    await dispatchInboundToAiReply(ARGS)
    expect(toolNames()).toEqual(['send_payment_methods'])
  })

  it('handles the payment tool call by sending the methods', async () => {
    h.loadPaymentSettings.mockResolvedValue(SETTINGS)
    h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: PAY_CALL })
    await dispatchInboundToAiReply(ARGS)
    expect(h.sendPaymentMethods).toHaveBeenCalledTimes(1)
    expect(h.sendPaymentMethods.mock.calls[0][1]).toMatchObject({
      accountId: 'acct-1',
      conversationId: 'conv-1',
      contactId: 'contact-1',
      userId: 'user-1',
      amount: 150,
      concept: 'Corte',
      method: 'yape',
    })
    expect(h.state.updatePayload).toBeNull()
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('hands the payment off (message + assignment + notice) when sending the methods fails', async () => {
    h.loadPaymentSettings.mockResolvedValue(SETTINGS)
    h.sendPaymentMethods.mockResolvedValue(false)
    h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: PAY_CALL })
    await dispatchInboundToAiReply(ARGS)
    expect(h.handOffPayment).toHaveBeenCalledTimes(1)
    expect(h.handOffPayment.mock.calls[0][1]).toMatchObject({
      accountId: 'acct-1',
      conversationId: 'conv-1',
      contactId: 'contact-1',
      userId: 'user-1',
      settings: SETTINGS,
    })
    expect(h.state.updatePayload).toBeNull()
  })

  describe('model handoff while the bot cannot send methods', () => {
    const NO_SEND = { ...SETTINGS, bot_sends_methods: false }
    const asks = (content: string) =>
      h.buildConversationContext.mockResolvedValue([{ role: 'user', content }])

    it('hands the payment off when the customer asks how to pay', async () => {
      h.loadPaymentSettings.mockResolvedValue(NO_SEND)
      asks('Hola, ¿cómo pago? Me interesa')
      h.generateReply.mockResolvedValue({ text: '', handoff: true })
      await dispatchInboundToAiReply(ARGS)
      expect(h.handOffPayment).toHaveBeenCalledTimes(1)
      expect(h.state.updatePayload).toBeNull()
    })

    it('keeps the generic handoff when the message is not about paying', async () => {
      h.loadPaymentSettings.mockResolvedValue(NO_SEND)
      asks('Quiero hablar con una persona')
      h.generateReply.mockResolvedValue({ text: '', handoff: true })
      await dispatchInboundToAiReply(ARGS)
      expect(h.handOffPayment).not.toHaveBeenCalled()
      expect(h.state.updatePayload).toMatchObject({ ai_autoreply_disabled: true })
    })

    it('keeps the generic handoff when payments are off', async () => {
      asks('quiero pagar con yape')
      h.generateReply.mockResolvedValue({ text: '', handoff: true })
      await dispatchInboundToAiReply(ARGS)
      expect(h.handOffPayment).not.toHaveBeenCalled()
      expect(h.state.updatePayload).toMatchObject({ ai_autoreply_disabled: true })
    })

    it('keeps the generic handoff when the bot can send the methods', async () => {
      h.loadPaymentSettings.mockResolvedValue(SETTINGS)
      asks('quiero pagar con yape')
      h.generateReply.mockResolvedValue({ text: '', handoff: true })
      await dispatchInboundToAiReply(ARGS)
      expect(h.handOffPayment).not.toHaveBeenCalled()
      expect(h.state.updatePayload).toMatchObject({ ai_autoreply_disabled: true })
    })
  })

  it('leaves products out of the prompt when payments are off', async () => {
    h.state.products = [{ name: 'Corte', price: 10, currency: 'PEN', description: null }]
    h.loadPaymentSettings.mockResolvedValue(null)
    await dispatchInboundToAiReply(ARGS)
    const prompt = h.generateReply.mock.calls[0][0].systemPrompt as string
    expect(prompt).not.toContain('Corte')
    expect(prompt).not.toContain('precios oficiales')
  })

  it('adds products when use_products is on even with payments off', async () => {
    h.state.products = [{ name: 'Corte', price: 10, currency: 'PEN', description: null }]
    h.loadPaymentSettings.mockResolvedValue(null)
    h.loadPriceSettings.mockResolvedValue({ account_id: 'acct-1', use_products: true })
    await dispatchInboundToAiReply(ARGS)
    const prompt = h.generateReply.mock.calls[0][0].systemPrompt as string
    expect(prompt).toContain('- Corte: S/ 10.00 (PEN)')
    expect(prompt).not.toContain('send_payment_methods')
  })

  it('keeps the prompt unchanged with no price settings and payments off', async () => {
    h.state.products = [{ name: 'Corte', price: 10, currency: 'PEN', description: null }]
    h.loadPaymentSettings.mockResolvedValue(null)
    h.loadPriceSettings.mockResolvedValue(null)
    await dispatchInboundToAiReply(ARGS)
    const prompt = h.generateReply.mock.calls[0][0].systemPrompt as string
    expect(prompt).not.toContain('Corte')
    expect(prompt).not.toContain('precios oficiales')
  })

  it('injects products and payment instructions into the system prompt', async () => {
    h.state.products = [{ name: 'Corte', price: 10, currency: 'PEN', description: null }]
    h.loadPaymentSettings.mockResolvedValue(SETTINGS)
    await dispatchInboundToAiReply(ARGS)
    const prompt = h.generateReply.mock.calls[0][0].systemPrompt as string
    expect(prompt).toContain('- Corte: S/ 10.00 (PEN)')
    expect(prompt).toContain('send_payment_methods')
  })
})

describe('dispatchInboundToAiReply — precios por confirmar', () => {
  const PRODUCT = { name: 'Corte', price: 50, currency: 'PEN', description: null }
  const CALL = { name: 'confirm_price', arguments: { product: 'Corte' } }
  const PRICE_SETTINGS = { use_products: true, verify_prices: true, conflict_action: 'ask_approver', approver_timeout_minutes: 10 }

  function toolNames(): string[] {
    const tools = h.generateReply.mock.calls.at(-1)?.[0].tools as { name: string }[] | undefined
    return (tools ?? []).map((t) => t.name)
  }
  const prompt = () => h.generateReply.mock.calls.at(-1)?.[0].systemPrompt as string

  beforeEach(() => {
    h.state.products = [PRODUCT]
    h.state.openConflicts = [{ product_name: 'Corte' }]
    h.loadPriceSettings.mockResolvedValue(PRICE_SETTINGS)
  })

  it('passes confirm_price only with verify on and open conflicts', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(toolNames()).toEqual(['confirm_price'])
    expect(prompt()).not.toContain('S/ 50.00')
    expect(prompt()).toContain('- Corte: precio por confirmar (llama a confirm_price)')
    expect(prompt()).toContain('Precios por confirmar (no los digas): Corte. Si el cliente pregunta el precio de uno de ellos, llama a confirm_price.')

    h.loadPriceSettings.mockResolvedValue({ ...PRICE_SETTINGS, verify_prices: false })
    await dispatchInboundToAiReply(ARGS)
    expect(toolNames()).toEqual([])
    expect(prompt()).not.toContain('Precios por confirmar')

    h.loadPriceSettings.mockResolvedValue(PRICE_SETTINGS)
    h.state.openConflicts = []
    await dispatchInboundToAiReply(ARGS)
    expect(toolNames()).toEqual([])

    h.state.openConflicts = [{ product_name: 'Corte' }]
    h.state.products = []
    await dispatchInboundToAiReply(ARGS)
    expect(toolNames()).toEqual([])
  })

  it('handles confirm_price by asking the approver', async () => {
    h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: CALL })
    await dispatchInboundToAiReply(ARGS)
    expect(h.askPriceQuestion).toHaveBeenCalledTimes(1)
    expect(h.askPriceQuestion.mock.calls[0][1]).toMatchObject({
      accountId: 'acct-1',
      conversationId: 'conv-1',
      contactId: 'contact-1',
      userId: 'user-1',
      productName: 'Corte',
      settings: PRICE_SETTINGS,
    })
    expect(h.state.updatePayload).toBeNull()
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('hands off with message + notification when the question cannot be asked', async () => {
    h.askPriceQuestion.mockResolvedValue(false)
    h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: CALL })
    await dispatchInboundToAiReply(ARGS)
    expect(h.handOffPriceQuestion).toHaveBeenCalledTimes(1)
    expect(h.handOffPriceQuestion.mock.calls[0][1]).toMatchObject({
      accountId: 'acct-1',
      conversationId: 'conv-1',
      contactId: 'contact-1',
      productName: 'Corte',
      userId: 'user-1',
    })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('hands off with the price handoff when confirm_price args are unparseable', async () => {
    h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: { name: 'confirm_price', arguments: {} } })
    await dispatchInboundToAiReply(ARGS)
    expect(h.askPriceQuestion).not.toHaveBeenCalled()
    expect(h.handOffPriceQuestion).toHaveBeenCalledTimes(1)
    expect(h.handOffPriceQuestion.mock.calls[0][1]).toMatchObject({ productName: 'Corte' })
  })

  it('tells the bot not to use conflicted prices as payment amounts', async () => {
    await dispatchInboundToAiReply(ARGS)
    expect(prompt()).toContain('No los uses como monto en send_payment_methods; primero llama a confirm_price.')
  })

  describe('send_payment_methods with a conflicted product', () => {
    const PAY_CALL = (args: Record<string, unknown>) => ({ name: 'send_payment_methods', arguments: args })
    const SETTINGS = {
      enabled: true,
      bot_sends_methods: true,
      methods: [{ id: 'm1', kind: 'yape', phone: '999', holder_name: 'Ana', qr_image_path: null }],
    }
    beforeEach(() => {
      h.loadPaymentSettings.mockResolvedValue(SETTINGS)
      h.sendPaymentMethods.mockResolvedValue(true)
    })
    it('drops the amount when the concept names a conflicted product', async () => {
      h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: PAY_CALL({ amount: 50, concept: 'Pago de Corte de cabello' }) })
      await dispatchInboundToAiReply(ARGS)
      expect(h.sendPaymentMethods).toHaveBeenCalledTimes(1)
      expect(h.sendPaymentMethods.mock.calls[0][1]).toMatchObject({ amount: null, concept: 'Pago de Corte de cabello' })
    })
    it('keeps the amount for an unrelated concept', async () => {
      h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: PAY_CALL({ amount: 30, concept: 'Tinte' }) })
      await dispatchInboundToAiReply(ARGS)
      expect(h.sendPaymentMethods.mock.calls[0][1]).toMatchObject({ amount: 30 })
    })
    it('keeps the amount when price verification is off', async () => {
      h.loadPriceSettings.mockResolvedValue({ ...PRICE_SETTINGS, verify_prices: false })
      h.generateReply.mockResolvedValue({ text: '', handoff: false, toolCall: PAY_CALL({ amount: 50, concept: 'Corte' }) })
      await dispatchInboundToAiReply(ARGS)
      expect(h.sendPaymentMethods.mock.calls[0][1]).toMatchObject({ amount: 50 })
    })
  })
})
