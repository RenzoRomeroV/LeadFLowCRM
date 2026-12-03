import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  publishFacebookPost: vi.fn(),
  createInstagramMediaContainer: vi.fn(),
  waitForInstagramContainerReady: vi.fn(),
  publishInstagramContainer: vi.fn(),
}))

vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: () => 'token' }))
vi.mock('./meta-api', () => h)

import { publishSocialPost } from './publish-post'

const POST = {
  id: 'post-1',
  body: 'Prueba LeadFlow gratis',
  media_path: 'account-acc-1/generated/ad.jpg',
  media_kind: 'image',
  publish_to_facebook: true,
  publish_to_instagram: true,
  facebook_post_id: null,
  facebook_publish_error: null,
  instagram_post_id: null,
  instagram_publish_error: null,
  published_at: null,
  product_id: 'prod-1',
  whatsapp_number: '51980740893',
  ref_code: 'P7F3K2',
}

function fakeSupabase(post: Record<string, unknown>) {
  const chain = (result: unknown) => {
    const c: Record<string, unknown> = {}
    for (const m of ['eq', 'or', 'in', 'select', 'update']) c[m] = () => c
    c.maybeSingle = () => Promise.resolve({ data: result, error: null })
    c.then = (resolve: (v: unknown) => unknown) => resolve({ data: result, error: null })
    return c
  }
  return {
    from(table: string) {
      if (table === 'social_posts') return chain([post])
      if (table === 'products') return chain({ name: 'LeadFlow CRM' })
      if (table === 'social_accounts')
        return chain([
          { platform: 'facebook', external_id: 'page-1', access_token: 'enc' },
          { platform: 'instagram', external_id: 'ig-1', access_token: 'enc' },
        ])
      throw new Error(`unexpected table ${table}`)
    },
    storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: 'https://cdn.test/ad.jpg' } }) }) },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  h.publishFacebookPost.mockResolvedValue({ postId: 'fb-1' })
  h.createInstagramMediaContainer.mockResolvedValue({ containerId: 'c-1' })
  h.waitForInstagramContainerReady.mockResolvedValue(undefined)
  h.publishInstagramContainer.mockResolvedValue({ postId: 'ig-1' })
})

describe('publishSocialPost — WhatsApp contact in the caption', () => {
  it('adds the wa.me link on Facebook and the number + code on Instagram', async () => {
    const out = await publishSocialPost(fakeSupabase(POST) as never, 'acc-1', 'post-1')
    expect(out).toMatchObject({ kind: 'ok', status: 'published' })
    const fbCaption = h.publishFacebookPost.mock.calls[0]![0].caption as string
    expect(fbCaption.startsWith('Prueba LeadFlow gratis\n\n')).toBe(true)
    expect(fbCaption).toContain('https://wa.me/51980740893?text=')
    expect(decodeURIComponent(fbCaption)).toContain('vi su publicación de LeadFlow CRM')
    const igCaption = h.createInstagramMediaContainer.mock.calls[0]![0].caption as string
    expect(igCaption).toContain('+51980740893')
    expect(igCaption).toContain('P7F3K2')
    expect(igCaption).not.toContain('wa.me')
  })

  it('publishes the caption as-is when the post has no WhatsApp contact', async () => {
    await publishSocialPost(fakeSupabase({ ...POST, whatsapp_number: null, ref_code: null }) as never, 'acc-1', 'post-1')
    expect(h.publishFacebookPost.mock.calls[0]![0].caption).toBe('Prueba LeadFlow gratis')
  })
})
