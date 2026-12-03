import { describe, expect, it } from 'vitest'

import { resolveQuickReplyPatch, type StoredQuickReply } from './patch'

const validPayload = {
  kind: 'buttons',
  body: 'Pick one',
  buttons: [{ id: 'yes', title: 'Yes' }],
}

const textRow: StoredQuickReply = {
  kind: 'text',
  content_text: 'Hello there',
  interactive_payload: null,
}

const interactiveRow: StoredQuickReply = {
  kind: 'interactive',
  content_text: null,
  interactive_payload: validPayload,
}

describe('resolveQuickReplyPatch', () => {
  it('allows a title-only edit', () => {
    expect(resolveQuickReplyPatch({ title: ' New ' }, textRow)).toEqual({
      ok: true,
      update: { title: 'New' },
    })
  })

  it('rejects emptying the text of a text quick reply without a kind', () => {
    expect(resolveQuickReplyPatch({ content_text: '   ' }, textRow).ok).toBe(false)
    expect(resolveQuickReplyPatch({ content_text: null }, textRow).ok).toBe(false)
  })

  it('rejects a non-string content_text', () => {
    expect(resolveQuickReplyPatch({ content_text: 42 }, textRow).ok).toBe(false)
  })

  it('rejects clearing the payload of an interactive quick reply without a kind', () => {
    expect(
      resolveQuickReplyPatch({ interactive_payload: null }, interactiveRow).ok,
    ).toBe(false)
  })

  it('accepts a partial text edit on a text row', () => {
    expect(resolveQuickReplyPatch({ content_text: 'Updated' }, textRow)).toEqual({
      ok: true,
      update: { content_text: 'Updated' },
    })
  })

  it('switches kind and clears the other column', () => {
    expect(
      resolveQuickReplyPatch(
        { kind: 'interactive', interactive_payload: validPayload },
        textRow,
      ),
    ).toEqual({
      ok: true,
      update: {
        kind: 'interactive',
        interactive_payload: validPayload,
        content_text: null,
        media_url: null,
      },
    })
  })

  it('rejects switching to text without content', () => {
    expect(resolveQuickReplyPatch({ kind: 'text' }, interactiveRow).ok).toBe(false)
  })

  it('rejects an unknown kind and an empty title', () => {
    expect(resolveQuickReplyPatch({ kind: 'audio' }, textRow).ok).toBe(false)
    expect(resolveQuickReplyPatch({ title: '  ' }, textRow).ok).toBe(false)
  })

  describe('image', () => {
    const ACC = '7a9a0ba3-d4f2-4b10-be96-18e629b60572'
    const ctx = { accountId: ACC, storageBase: 'https://abc.supabase.co' }
    const img = `https://abc.supabase.co/storage/v1/object/public/chat-media/account-${ACC}/1-torta.jpg`

    it('adds an image to a text quick reply', () => {
      expect(resolveQuickReplyPatch({ media_url: img }, textRow, ctx)).toEqual({ ok: true, update: { media_url: img } })
    })

    it('allows an image with no text, but not an empty reply', () => {
      expect(resolveQuickReplyPatch({ content_text: '', media_url: img }, textRow, ctx).ok).toBe(true)
      expect(resolveQuickReplyPatch({ content_text: '' }, { ...textRow, media_url: img }, ctx).ok).toBe(true)
      expect(resolveQuickReplyPatch({ content_text: '', media_url: null }, textRow, ctx).ok).toBe(false)
    })

    it('rejects an image from outside the account', () => {
      const foreign = img.replace(ACC, '00000000-0000-0000-0000-000000000000')
      expect(resolveQuickReplyPatch({ media_url: foreign }, textRow, ctx).ok).toBe(false)
    })

    it('drops the image when switching to interactive', () => {
      const r = resolveQuickReplyPatch(
        { kind: 'interactive', interactive_payload: validPayload },
        { ...textRow, media_url: img },
        ctx,
      )
      expect(r).toMatchObject({ ok: true, update: { media_url: null } })
    })
  })

  it('does not re-validate a stale payload on a text row for a title edit', () => {
    const legacy = { ...textRow, interactive_payload: { junk: true } }
    expect(resolveQuickReplyPatch({ title: 'x' }, legacy).ok).toBe(true)
  })
})
