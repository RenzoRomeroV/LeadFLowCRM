import { describe, it, expect, vi } from 'vitest'
import { logAiUsage, logAiImageUsage } from './usage'
import type { SupabaseClient } from '@supabase/supabase-js'

function fakeDb() {
  const insert = vi.fn().mockResolvedValue({ error: null })
  const db = { from: vi.fn(() => ({ insert })) }
  return { db: db as unknown as SupabaseClient, insert, from: db.from }
}

describe('logAiUsage', () => {
  it('inserts a row mapping normalized usage to the log columns', async () => {
    const { db, insert, from } = fakeDb()
    await logAiUsage(db, {
      accountId: 'acct-1',
      conversationId: 'conv-1',
      mode: 'auto_reply',
      provider: 'anthropic',
      model: 'claude-x',
      usage: { promptTokens: 30, completionTokens: 6, totalTokens: 36 },
    })
    expect(from).toHaveBeenCalledWith('ai_usage_log')
    expect(insert).toHaveBeenCalledWith({
      account_id: 'acct-1',
      conversation_id: 'conv-1',
      mode: 'auto_reply',
      provider: 'anthropic',
      model: 'claude-x',
      prompt_tokens: 30,
      completion_tokens: 6,
      total_tokens: 36,
      // 'claude-x' isn't in the pricing table (not a real model this
      // project ships) — cost_usd stays null, never fabricated.
      cost_usd: null,
    })
  })

  it('computes cost_usd for a model that is in the pricing table (RQ2026-1003)', async () => {
    const { db, insert } = fakeDb()
    await logAiUsage(db, {
      accountId: 'acct-1',
      conversationId: 'conv-1',
      mode: 'draft',
      provider: 'openai',
      model: 'gpt-5.4-mini',
      usage: { promptTokens: 1_000_000, completionTokens: 1_000_000, totalTokens: 2_000_000 },
    })
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ cost_usd: 0.75 + 4.5 }))
  })

  it('is a no-op when the provider reported no usage', async () => {
    const { db, from } = fakeDb()
    await logAiUsage(db, {
      accountId: 'acct-1',
      conversationId: null,
      mode: 'draft',
      provider: 'openai',
      model: 'gpt-x',
      usage: null,
    })
    expect(from).not.toHaveBeenCalled()
  })

  it('never throws when the insert errors', async () => {
    const insert = vi.fn().mockResolvedValue({ error: { message: 'boom' } })
    const db = { from: vi.fn(() => ({ insert })) } as unknown as SupabaseClient
    await expect(
      logAiUsage(db, {
        accountId: 'acct-1',
        conversationId: 'conv-1',
        mode: 'draft',
        provider: 'openai',
        model: 'gpt-x',
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      }),
    ).resolves.toBeUndefined()
  })
})

describe('logAiImageUsage (token-billed GPT-Image-2.6)', () => {
  it('logs the real cost and token counts OpenAI reported', async () => {
    const { db, insert } = fakeDb()
    await logAiImageUsage(db, {
      accountId: 'acct-1',
      conversationId: null,
      provider: 'openai',
      model: 'gpt-image-2.6-flare',
      quality: 'medium',
      usage: { textInputTokens: 100, imageInputTokens: 0, outputTokens: 1000 },
    })
    const row = insert.mock.calls[0]![0]
    expect(row).toMatchObject({ mode: 'ad_image', model: 'gpt-image-2.6-flare', prompt_tokens: 100, completion_tokens: 1000, total_tokens: 1100 })
    expect(row.cost_usd).toBeCloseTo((100 * 5 + 1000 * 30) / 1_000_000, 8)
  })
})

describe('logAiImageUsage', () => {
  it("inserts a flat-cost 'ad_image' row with zero token counts", async () => {
    const { db, insert, from } = fakeDb()
    await logAiImageUsage(db, {
      accountId: 'acct-1',
      conversationId: null,
      provider: 'openai',
      model: 'gpt-image-1-mini',
    })
    expect(from).toHaveBeenCalledWith('ai_usage_log')
    expect(insert).toHaveBeenCalledWith({
      account_id: 'acct-1',
      conversation_id: null,
      mode: 'ad_image',
      provider: 'openai',
      model: 'gpt-image-1-mini',
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0.011,
    })
  })

  it('never throws when the insert errors', async () => {
    const insert = vi.fn().mockResolvedValue({ error: { message: 'boom' } })
    const db = { from: vi.fn(() => ({ insert })) } as unknown as SupabaseClient
    await expect(
      logAiImageUsage(db, {
        accountId: 'acct-1',
        conversationId: null,
        provider: 'openai',
        model: 'gpt-image-1-mini',
      }),
    ).resolves.toBeUndefined()
  })
})
