import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb, type FakeCall, type Respond } from './__fixtures__/fake-db'

const h = vi.hoisted(() => ({
  sendMessageToConversation: vi.fn(),
  resolveConversationByPhone: vi.fn(),
  getPhoneNumberHealth: vi.fn(),
  tagContact: vi.fn(),
}))
vi.mock('@/lib/whatsapp/send-message', () => ({ sendMessageToConversation: h.sendMessageToConversation }))
vi.mock('@/lib/whatsapp/resolve-conversation', () => ({ resolveConversationByPhone: h.resolveConversationByPhone }))
vi.mock('@/lib/whatsapp/meta-api', () => ({ getPhoneNumberHealth: h.getPhoneNumberHealth }))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: () => 'token' }))
vi.mock('@/lib/api/v1/contacts', () => ({ resolveAuditUserId: async () => 'owner-1' }))
vi.mock('./opt-out', () => ({ tagContact: h.tagContact, PROSPECT_TAG: 'Prospección' }))

import { runProspectingTick, sendNextForAccount } from './sender'

// Wednesday 10:00 in Lima.
const NOW = new Date('2026-12-02T15:00:00Z')
const FRESH_CHECK = new Date('2026-12-02T14:50:00Z').toISOString()

const DAY_START = '2026-12-02T05:00:00.000Z' // Lima midnight for NOW

let settings: Record<string, unknown>
let sentToday: number
let sentSinceResume: number | null
let rejectedToday: number
let template: Record<string, unknown> | null
let claim: unknown
let quality: string
let respond: Respond
let fake: ReturnType<typeof fakeDb>

const hasFilter = (c: FakeCall, kind: string, col: string) => c.filters.some(([k, f]) => k === kind && f === col)

beforeEach(() => {
  vi.clearAllMocks()
  settings = {
    account_id: 'acc-1',
    interval_minutes: 5,
    daily_limit: 30,
    window_start: '09:00:00',
    window_end: '18:00:00',
    window_days: [1, 2, 3, 4, 5, 6],
    timezone: 'America/Lima',
    paused_reason: null,
    last_quality: 'GREEN',
    last_quality_checked_at: FRESH_CHECK,
    consecutive_failures: 0,
    rate_check_since: null,
  }
  sentToday = 3
  sentSinceResume = null
  rejectedToday = 0
  template = {
    body_text: 'Hola, {{1}} 👋 tienen {{2}} ⭐',
    buttons: [{ type: 'QUICK_REPLY', text: 'Sí, quiero ver' }, { type: 'QUICK_REPLY', text: 'No, gracias' }],
    status: 'APPROVED',
    category: 'MARKETING',
  }
  claim = [{ prospect_id: 'p1', campaign_id: 'camp-1' }]
  quality = 'GREEN'
  respond = (c) => {
    if (c.table === 'prospecting_settings' && c.op === 'select') return { data: settings }
    if (c.table === 'prospects' && c.op === 'select' && hasFilter(c, 'gte', 'sent_at')) {
      const since = c.filters.find(([k, f]) => k === 'gte' && f === 'sent_at')![2]
      return { count: since === DAY_START || sentSinceResume === null ? sentToday : sentSinceResume }
    }
    if (c.table === 'prospects' && c.op === 'select' && hasFilter(c, 'gte', 'responded_at')) return { count: rejectedToday }
    if (c.table === 'prospects' && c.op === 'select')
      return { data: { id: 'p1', name: 'Barba Negra', rating: 4.7, phone_e164: '+51973032107' } }
    if (c.table === 'prospect_campaigns' && c.op === 'select' && c.single)
      return { data: { id: 'camp-1', template_name: 'prospeccion_automatizacion', template_language: 'es', offer: 'automation' } }
    if (c.table === 'prospect_campaigns' && c.op === 'select') return { data: [{ account_id: 'acc-1' }, { account_id: 'acc-2' }, { account_id: 'acc-1' }] }
    if (c.table === 'message_templates') return { data: template }
    if (c.table === 'whatsapp_config') return { data: { phone_number_id: 'pn-1', access_token: 'enc' } }
    if (c.table === 'claim_prospect_send') return { data: claim }
    return undefined
  }
  fake = fakeDb((c) => respond(c))
  h.resolveConversationByPhone.mockResolvedValue({ conversationId: 'conv-1', contactId: 'contact-1' })
  h.sendMessageToConversation.mockResolvedValue({ messageId: 'msg-1', whatsappMessageId: 'wamid.1' })
  h.getPhoneNumberHealth.mockImplementation(async () => ({ quality_rating: quality }))
})

const run = (now = NOW) => sendNextForAccount(fake.db as never, 'acc-1', now)
const claimed = () => fake.find('claim_prospect_send', 'rpc').length

describe('sendNextForAccount', () => {
  it('does nothing outside the window (Lima 08:59, Sunday)', async () => {
    expect(await run(new Date('2026-12-02T13:59:00Z'))).toBe('outside_window')
    expect(await run(new Date('2026-12-06T15:00:00Z'))).toBe('outside_window')
    expect(claimed()).toBe(0)
  })

  it('stops at the daily limit', async () => {
    sentToday = 30
    expect(await run()).toBe('daily_limit')
    expect(claimed()).toBe(0)
  })

  it('does nothing while paused', async () => {
    settings.paused_reason = 'quality_yellow'
    expect(await run()).toBe('paused')
    expect(claimed()).toBe(0)
  })

  it('pauses the account when the number turns YELLOW (checked every 30 min)', async () => {
    settings.last_quality_checked_at = new Date('2026-12-02T14:00:00Z').toISOString()
    quality = 'YELLOW'
    expect(await run()).toBe('paused')
    expect(h.getPhoneNumberHealth).toHaveBeenCalledWith({ phoneNumberId: 'pn-1', accessToken: 'token' })
    const updates = fake.find('prospecting_settings', 'update').map((c) => c.payload as Record<string, unknown>)
    expect(updates).toContainEqual(expect.objectContaining({ last_quality: 'YELLOW' }))
    expect(updates).toContainEqual(expect.objectContaining({ paused_reason: 'quality_yellow' }))
    expect(claimed()).toBe(0)
  })

  it('does not re-check quality within 30 minutes', async () => {
    await run()
    expect(h.getPhoneNumberHealth).not.toHaveBeenCalled()
  })

  it('pauses when more than 15% reject today (with at least 10 sent)', async () => {
    sentToday = 10
    rejectedToday = 2
    expect(await run()).toBe('paused')
    expect(fake.find('prospecting_settings', 'update').map((c) => c.payload)).toContainEqual(
      expect.objectContaining({ paused_reason: 'opt_out_rate' }),
    )
  })

  it('is a no-op when the claim returns nothing (interval not elapsed or no one left)', async () => {
    claim = []
    expect(await run()).toBe('not_due')
    expect(h.sendMessageToConversation).not.toHaveBeenCalled()
  })

  it('sends the template with YES/NO payloads and records everything', async () => {
    expect(await run()).toBe('sent')
    expect(h.resolveConversationByPhone).toHaveBeenCalledWith(fake.db, 'acc-1', '+51973032107', 'Barba Negra')
    expect(h.sendMessageToConversation).toHaveBeenCalledWith(fake.db, 'acc-1', {
      conversationId: 'conv-1',
      messageType: 'template',
      templateName: 'prospeccion_automatizacion',
      templateLanguage: 'es',
      templateMessageParams: { body: ['Barba Negra', '4.7'], buttonParams: { 0: 'PROSPECT_YES:p1', 1: 'PROSPECT_NO:p1' } },
    })
    const update = fake.find('prospects', 'update').at(-1)!
    expect(update.payload).toMatchObject({
      status: 'sent',
      whatsapp_message_id: 'wamid.1',
      contact_id: 'contact-1',
      conversation_id: 'conv-1',
      error: null,
    })
    expect(h.tagContact).toHaveBeenCalledWith(fake.db, expect.objectContaining({ contactId: 'contact-1', tagName: 'Prospección' }))
    expect(fake.find('ad_attributions', 'insert')[0]!.payload).toMatchObject({
      account_id: 'acc-1',
      contact_id: 'contact-1',
      conversation_id: 'conv-1',
      ad_id: 'prospect:camp-1',
      headline: 'Prospección: automatización',
      body: 'Hola, Barba Negra 👋 tienen 4.7 ⭐',
      media_type: 'prospecting',
    })
  })

  it('marks a number without WhatsApp as failed and moves it to calls, without throwing', async () => {
    h.sendMessageToConversation.mockRejectedValue(new Error('(#131026) Message undeliverable'))
    expect(await run()).toBe('failed')
    expect(fake.find('prospects', 'update').at(-1)!.payload).toMatchObject({
      status: 'failed',
      route: 'calls',
      call_status: 'pending',
      error: '(#131026) Message undeliverable',
    })
  })

  // Final review: account-wide problems used to burn the approved list into
  // "failed" one prospect per interval. Now: pause + back to approved.
  it('a template deleted/paused in Meta pauses the account and keeps the prospect approved', async () => {
    h.sendMessageToConversation.mockRejectedValue(new Error('Meta API error: (#132001) Template name does not exist'))
    expect(await run()).toBe('paused')
    expect(fake.find('prospects', 'update').at(-1)!.payload).toMatchObject({
      status: 'approved',
      contact_id: 'contact-1',
      conversation_id: 'conv-1',
    })
    expect(fake.find('prospecting_settings', 'update').map((c) => c.payload)).toContainEqual(
      expect.objectContaining({ paused_reason: 'template_unavailable' }),
    )
  })

  it('a missing WhatsApp setup pauses instead of moving the list to calls', async () => {
    const err = Object.assign(new Error('WhatsApp not configured. Please set up your WhatsApp integration first.'), {
      code: 'whatsapp_not_configured',
    })
    h.resolveConversationByPhone.mockRejectedValue(err)
    expect(await run()).toBe('paused')
    const payload = fake.find('prospects', 'update').at(-1)!.payload as Record<string, unknown>
    expect(payload).toMatchObject({ status: 'approved' })
    expect(payload.route).toBeUndefined()
    expect(fake.find('prospecting_settings', 'update').map((c) => c.payload)).toContainEqual(
      expect.objectContaining({ paused_reason: 'whatsapp_unavailable' }),
    )
  })

  it('checks the campaign template (same language) is still approved before sending', async () => {
    template = { ...template!, status: 'PAUSED' }
    expect(await run()).toBe('paused')
    expect(h.sendMessageToConversation).not.toHaveBeenCalled()
    expect(fake.find('message_templates', 'select')[0]!.filters).toContainEqual(['eq', 'language', 'es'])
    expect(fake.find('prospects', 'update').at(-1)!.payload).toMatchObject({ status: 'approved' })
  })

  it('pauses after three unexplained failures in a row', async () => {
    settings.consecutive_failures = 2
    h.sendMessageToConversation.mockRejectedValue(new Error('socket hang up'))
    expect(await run()).toBe('failed')
    const updates = fake.find('prospecting_settings', 'update').map((c) => c.payload)
    expect(updates).toContainEqual(expect.objectContaining({ consecutive_failures: 3 }))
    expect(updates).toContainEqual(expect.objectContaining({ paused_reason: 'send_errors' }))
  })

  it('a successful send resets the failure streak', async () => {
    settings.consecutive_failures = 2
    expect(await run()).toBe('sent')
    expect(fake.find('prospecting_settings', 'update').map((c) => c.payload)).toContainEqual(
      expect.objectContaining({ consecutive_failures: 0 }),
    )
  })

  it('a message Meta accepted but we could not save still counts as sent', async () => {
    h.sendMessageToConversation.mockRejectedValue(
      Object.assign(new Error('Message sent to Meta but failed to save to DB: timeout'), { code: 'db_error' }),
    )
    expect(await run()).toBe('sent')
    expect(fake.find('prospects', 'update').at(-1)!.payload).toMatchObject({ status: 'sent', contact_id: 'contact-1' })
  })

  // Final review: "Reanudar" after an opt-out-rate pause re-paused on the next
  // tick because the same day's rate was recomputed.
  it('after "Reanudar", the rejection rate only counts sends since the resume', async () => {
    settings.rate_check_since = '2026-12-02T14:30:00.000Z'
    sentToday = 12
    sentSinceResume = 2
    rejectedToday = 5
    expect(await run()).toBe('sent')
  })
})

describe('runProspectingTick', () => {
  it('tries at most one send per account with a running campaign', async () => {
    const out = await runProspectingTick(fake.db as never, NOW)
    expect(out.accounts).toBe(2)
    expect(claimed()).toBe(2)
    expect(fake.find('claim_prospect_send', 'rpc').map((c) => c.payload)).toEqual([
      { p_account_id: 'acc-1' },
      { p_account_id: 'acc-2' },
    ])
  })
})
