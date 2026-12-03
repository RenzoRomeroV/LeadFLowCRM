import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  logAiImageUsage: vi.fn(),
  generateAdImage: vi.fn(),
  loadAiConfig: vi.fn(),
  download: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({ supabase: {}, accountId: 'acct-1', userId: 'user-1' })),
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))
vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>()
  return { ...actual, checkRateLimit: () => ({ success: true }) }
})
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: h.loadAiConfig }))
vi.mock('@/lib/ai/ad-image', () => ({
  buildAdImagePrompt: () => 'prompt',
  generateAdImage: h.generateAdImage,
  OPENAI_IMAGE_MODEL: 'gpt-image-1-mini',
}))
vi.mock('@/lib/ai/usage', () => ({ logAiImageUsage: h.logAiImageUsage }))
vi.mock('@/lib/ai/admin-client', () => ({
  supabaseAdmin: () => ({
    storage: {
      from: () => ({
        upload: () => Promise.resolve({ error: null }),
        getPublicUrl: () => ({ data: { publicUrl: 'https://cdn.test/ad-image.jpg' } }),
        download: h.download,
      }),
    },
  }),
}))

import { POST } from './route'

function request(extra: Record<string, unknown> = {}) {
  return new Request('https://x.test/api/publicidad/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idea: 'a red shoe', ...extra }),
  })
}

beforeEach(() => {
  h.logAiImageUsage.mockReset()
  h.generateAdImage.mockReset()
  h.download.mockReset()
  h.generateAdImage.mockResolvedValue({ base64: Buffer.from('fake').toString('base64') })
  h.loadAiConfig.mockReset()
  h.loadAiConfig.mockResolvedValue({ provider: 'openai', apiKey: 'sk-test', model: 'gpt-5.4-mini' })
})

describe('POST /api/publicidad/generate-image — cost logging (RQ2026-1003)', () => {
  it('logs the flat image cost after a successful generation', async () => {
    const res = await POST(request())
    expect(res.status).toBe(200)
    expect(h.logAiImageUsage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ accountId: 'acct-1', provider: 'openai', model: 'gpt-image-1-mini' }),
    )
  })

  it('generates at the quality the user confirmed and logs the reported usage', async () => {
    const usage = { textInputTokens: 10, imageInputTokens: 0, outputTokens: 99 }
    h.generateAdImage.mockResolvedValue({ base64: Buffer.from('fake').toString('base64'), usage })
    const res = await POST(request({ quality: 'high' }))
    expect(res.status).toBe(200)
    expect(h.generateAdImage).toHaveBeenCalledWith('sk-test', 'prompt', 'high', expect.anything())
    expect(h.logAiImageUsage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ quality: 'high', usage }),
    )
  })

  it('with a brief, sends the art-direction prompt at the brief’s format size', async () => {
    const brief = { title: 'Cierra el mes con todo en orden', scene: 'Contadora con laptop', layout: 'headline_icons', format: 'portrait' }
    const res = await POST(request({ quality: 'high', brief }))
    expect(res.status).toBe(200)
    const [, prompt, quality, opts] = h.generateAdImage.mock.calls[0]!
    expect(prompt).toContain('"Cierra el mes con todo en orden"')
    expect(prompt).toMatch(/4:5/)
    expect(quality).toBe('high')
    expect(opts).toMatchObject({ size: '1536x1920', references: [] })
  })

  it('downloads only this account’s reference images and passes them in order', async () => {
    h.download.mockResolvedValue({ data: new Blob([new Uint8Array([1])], { type: 'image/png' }), error: null })
    await POST(
      request({
        brief: { title: 'T', scene: 'S' },
        references: [
          { path: 'account-acct-1/refs/logo.png', role: 'logo' },
          { path: 'account-acct-2/refs/steal.png', role: 'product' },
        ],
      }),
    )
    expect(h.download).toHaveBeenCalledTimes(1)
    expect(h.download).toHaveBeenCalledWith('account-acct-1/refs/logo.png')
    const [, prompt, , opts] = h.generateAdImage.mock.calls[0]!
    expect(opts.references).toHaveLength(1)
    expect(opts.references[0].filename).toBe('logo.png')
    expect(prompt).toMatch(/Imagen 1[^.]*logo/)
  })

  it('logs the model that actually generated the image', async () => {
    h.generateAdImage.mockResolvedValue({ base64: 'eA==', usage: null, model: 'gpt-image-2.6-sunburst' })
    await POST(request())
    expect(h.logAiImageUsage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ model: 'gpt-image-2.6-sunburst' }),
    )
  })

  it('falls back to medium quality for a missing or unknown value', async () => {
    await POST(request({ quality: 'ultra-max' }))
    await POST(request())
    expect(h.generateAdImage.mock.calls.map((c) => c[2])).toEqual(['medium', 'medium'])
  })
})
