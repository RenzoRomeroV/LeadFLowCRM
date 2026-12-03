import { describe, expect, it } from 'vitest'
import { parseQuickReplyMedia } from './media'

const BASE = 'https://abc.supabase.co'
const ACC = '7a9a0ba3-d4f2-4b10-be96-18e629b60572'
const own = `${BASE}/storage/v1/object/public/chat-media/account-${ACC}/1733150000-torta.jpg`

describe('parseQuickReplyMedia', () => {
  it('accepts an image the account uploaded to chat-media', () => {
    expect(parseQuickReplyMedia(own, { accountId: ACC, storageBase: BASE })).toEqual({ ok: true, media_url: own })
    const nested = `${BASE}/storage/v1/object/public/chat-media/account-${ACC}/leadflow/quick-reply-1.jpg`
    expect(parseQuickReplyMedia(nested, { accountId: ACC, storageBase: BASE })).toEqual({ ok: true, media_url: nested })
  })

  it('treats null / empty as "no image"', () => {
    expect(parseQuickReplyMedia(null, { accountId: ACC, storageBase: BASE })).toEqual({ ok: true, media_url: null })
    expect(parseQuickReplyMedia('', { accountId: ACC, storageBase: BASE })).toEqual({ ok: true, media_url: null })
  })

  it("rejects another account's file, another bucket, another host or a non-string", () => {
    const ctx = { accountId: ACC, storageBase: BASE }
    expect(parseQuickReplyMedia(own.replace(ACC, '00000000-0000-0000-0000-000000000000'), ctx).ok).toBe(false)
    expect(parseQuickReplyMedia(own.replace('chat-media', 'ad-media'), ctx).ok).toBe(false)
    expect(parseQuickReplyMedia(own.replace(BASE, 'https://evil.example'), ctx).ok).toBe(false)
    expect(parseQuickReplyMedia(`${BASE}/storage/v1/object/public/chat-media/account-${ACC}/../x.jpg`, ctx).ok).toBe(false)
    expect(parseQuickReplyMedia(42, ctx).ok).toBe(false)
  })
})
