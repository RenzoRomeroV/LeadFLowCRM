import { describe, expect, it, vi } from 'vitest'
import { adContextPromptText, attributePostReferral, linkAdToPost, loadAdContextText } from './post-referral'

/** Minimal chainable fake: each table returns its canned row; inserts are recorded. */
function fakeDb(tables: Record<string, unknown>) {
  const inserts: { table: string; row: Record<string, unknown> }[] = []
  const filters: { table: string; column: string; value: unknown }[] = []
  const db = {
    from(table: string) {
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filters.push({ table, column, value })
          return chain
        },
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: () => Promise.resolve({ data: tables[table] ?? null, error: null }),
        insert: (row: Record<string, unknown>) => {
          inserts.push({ table, row })
          return Promise.resolve({ error: null })
        },
      }
      return chain
    },
  }
  return { db, inserts, filters }
}

const CTX = { accountId: 'acc-1', contactId: 'contact-1', conversationId: 'conv-1' }

describe('attributePostReferral', () => {
  it('records which post and product the lead came from', async () => {
    const { db, inserts, filters } = fakeDb({
      social_posts: { id: 'post-1', product_id: 'prod-1', body: 'Prueba LeadFlow gratis' },
      products: { name: 'LeadFlow CRM' },
    })
    const row = await attributePostReferral(db as never, {
      ...CTX,
      text: 'Hola, vi su publicación de LeadFlow CRM y quiero más información (ref. P7F3K2)',
    })
    expect(filters).toContainEqual({ table: 'social_posts', column: 'ref_code', value: 'P7F3K2' })
    expect(filters).toContainEqual({ table: 'social_posts', column: 'account_id', value: 'acc-1' })
    expect(inserts).toEqual([
      {
        table: 'ad_attributions',
        row: expect.objectContaining({
          account_id: 'acc-1',
          contact_id: 'contact-1',
          conversation_id: 'conv-1',
          ad_id: 'post:P7F3K2',
          headline: 'Publicación: LeadFlow CRM',
          body: 'Prueba LeadFlow gratis',
          media_type: 'organic_facebook',
        }),
      },
    ])
    expect(row?.ad_id).toBe('post:P7F3K2')
  })

  it('does nothing without a code, or for a code no post of this account has', async () => {
    const none = fakeDb({})
    expect(await attributePostReferral(none.db as never, { ...CTX, text: 'Hola' })).toBeNull()
    expect(await attributePostReferral(none.db as never, { ...CTX, text: 'ref. P7F3K2' })).toBeNull()
    expect(none.inserts).toEqual([])
  })

  it('never throws (best effort inside the webhook)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const db = { from: () => { throw new Error('boom') } }
    await expect(attributePostReferral(db as never, { ...CTX, text: 'ref. P7F3K2' })).resolves.toBeNull()
    spy.mockRestore()
  })
})

describe('ad context for the chatbot', () => {
  it('tells the bot which ad or post the customer came from', () => {
    const text = adContextPromptText({ headline: 'Publicación: LeadFlow CRM', body: 'Prueba LeadFlow gratis 30 días' })
    expect(text).toContain('LeadFlow CRM')
    expect(text).toContain('Prueba LeadFlow gratis 30 días')
    expect(adContextPromptText({ headline: null, body: null })).toBeUndefined()
  })

  it('tells the bot when the contact is a prospect we wrote to first, and its goal', () => {
    const text = adContextPromptText({
      headline: 'Prospección: página web',
      body: 'Hola, Barbería MIL 👋 notamos que aún no tiene página web…',
      media_type: 'prospecting',
    })!
    expect(text).toContain('prospecto')
    expect(text).toContain('Prospección: página web')
    expect(text).toContain('Barbería MIL')
    expect(text).toContain('demo de 15 minutos')
    expect(text).toContain('No insistas')
  })

  it('loads the latest attribution of the conversation', async () => {
    const { db, filters } = fakeDb({ ad_attributions: { headline: 'Oferta', body: null } })
    expect(await loadAdContextText(db as never, 'conv-1')).toContain('Oferta')
    expect(filters).toContainEqual({ table: 'ad_attributions', column: 'conversation_id', value: 'conv-1' })
    expect(await loadAdContextText(fakeDb({}).db as never, 'conv-1')).toBeUndefined()
  })
})

describe('attributePostReferral network', () => {
  // The Facebook caption carries a wa.me link with the message already
  // written; on Instagram the person types the code. That tells the networks
  // apart for the Ranking.
  it('records Instagram when the person typed the code', async () => {
    const { db, inserts } = fakeDb({ social_posts: { id: 'post-1', product_id: null, body: 'x' } })
    await attributePostReferral(db as never, { ...CTX, text: 'hola, quiero info del código P7F3K2' })
    expect(inserts[0]?.row).toMatchObject({ media_type: 'organic_instagram' })
  })
})

describe('linkAdToPost (a boosted post, clicked as a Click-to-WhatsApp ad)', () => {
  const AD_ROW = {
    account_id: 'acc-1',
    contact_id: 'contact-1',
    conversation_id: 'conv-1',
    ad_id: '120210000000001',
    headline: 'Contixa',
    body: 'Cierre de mes con CONTIXA: automatiza tus procesos contables… https://wa.me/51980?text=Hola%20(ref.%20P7F3K2)',
    source_url: 'https://fb.me/abc',
    media_type: 'image',
    ctwa_clid: 'clid-1',
  }

  function postsDb(posts: unknown[], product: unknown = null) {
    const filters: { table: string; column: string; value: unknown }[] = []
    const db = {
      from(table: string) {
        const result = table === 'social_posts' ? { data: posts, error: null } : { data: product, error: null }
        const chain = {
          select: () => chain,
          eq: (column: string, value: unknown) => {
            filters.push({ table, column, value })
            return chain
          },
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => Promise.resolve(result),
          then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
        }
        return chain
      },
    }
    return { db, filters }
  }

  it('files the ad click under its post, so spend and sales add up per post', async () => {
    const { db, filters } = postsDb(
      [{ id: 'post-1', ref_code: 'P7F3K2', body: 'Cierre de mes con CONTIXA', product_id: 'prod-1' }],
      { name: 'Contixa' },
    )
    const row = await linkAdToPost(db as never, AD_ROW)
    expect(filters).toContainEqual({ table: 'social_posts', column: 'account_id', value: 'acc-1' })
    expect(row).toMatchObject({
      ad_id: 'post:P7F3K2',
      headline: 'Publicación promocionada: Contixa',
      ctwa_clid: 'clid-1',
      contact_id: 'contact-1',
    })
  })

  it('keeps the Meta ad as is when it promotes no post of ours', async () => {
    const { db } = postsDb([{ id: 'post-1', ref_code: 'PAB3CD', body: 'Otra cosa totalmente distinta de verdad', product_id: null }])
    expect(await linkAdToPost(db as never, AD_ROW)).toEqual(AD_ROW)
  })

  it('never fails the webhook', async () => {
    const db = { from: () => { throw new Error('db down') } }
    expect(await linkAdToPost(db as never, AD_ROW)).toEqual(AD_ROW)
  })

  it('leaves prospecting rows alone', async () => {
    const { db, filters } = postsDb([])
    const row = { ...AD_ROW, media_type: 'prospecting' }
    expect(await linkAdToPost(db as never, row)).toEqual(row)
    expect(filters).toHaveLength(0)
  })
})
