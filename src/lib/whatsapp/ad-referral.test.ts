import { describe, expect, it } from 'vitest'
import { buildAdAttributionRow } from './ad-referral'

describe('buildAdAttributionRow', () => {
  const context = { accountId: 'acct-1', contactId: 'contact-1', conversationId: 'conv-1' }

  it('builds a full row when the referral carries every field', () => {
    const row = buildAdAttributionRow(
      {
        source_id: 'ad-123',
        headline: 'Oferta especial',
        body: 'Escríbenos ahora',
        source_url: 'https://fb.me/xyz',
        media_type: 'image',
        ctwa_clid: 'clid-abc',
      },
      context,
    )
    expect(row).toEqual({
      account_id: 'acct-1',
      contact_id: 'contact-1',
      conversation_id: 'conv-1',
      ad_id: 'ad-123',
      headline: 'Oferta especial',
      body: 'Escríbenos ahora',
      source_url: 'https://fb.me/xyz',
      media_type: 'image',
      ctwa_clid: 'clid-abc',
    })
  })

  it('returns null when there is no referral at all', () => {
    expect(buildAdAttributionRow(undefined, context)).toBeNull()
  })

  it('returns null when the referral has no source_id (nothing to attribute)', () => {
    expect(buildAdAttributionRow({ headline: 'sin id' }, context)).toBeNull()
  })

  it('fills missing optional fields with null rather than undefined', () => {
    const row = buildAdAttributionRow({ source_id: 'ad-1' }, context)
    expect(row).toMatchObject({
      ad_id: 'ad-1',
      headline: null,
      body: null,
      source_url: null,
      media_type: null,
      ctwa_clid: null,
    })
  })
})
