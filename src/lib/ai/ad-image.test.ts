import { describe, expect, it, vi, beforeEach } from 'vitest'
import { buildAdImagePrompt, generateAdImage } from './ad-image'

describe('buildAdImagePrompt', () => {
  it('includes the user idea verbatim', () => {
    const prompt = buildAdImagePrompt('20% de descuento en combos este fin de semana', null)
    expect(prompt).toContain('20% de descuento en combos este fin de semana')
  })

  it('always forbids rendering text, numbers or prices in the image', () => {
    const prompt = buildAdImagePrompt('promo', null)
    expect(prompt).toMatch(/no (incluyas|renderices|dibujes).*(texto|números|precios)/i)
  })

  it('anchors the scene to the real product name when one is given', () => {
    const prompt = buildAdImagePrompt('promo de verano', {
      name: 'Combo familiar',
      description: '4 hamburguesas + papas + gaseosa',
    })
    expect(prompt).toContain('Combo familiar')
    expect(prompt).toContain('4 hamburguesas + papas + gaseosa')
    expect(prompt).toMatch(/producto real/i)
  })

  it('produces a usable prompt with no product selected', () => {
    const prompt = buildAdImagePrompt('promo de verano', null)
    expect(prompt.length).toBeGreaterThan(20)
  })
})

describe('generateAdImage', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('requests jpeg output — Instagram publishing only accepts JPEG for image_url', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: 'abc123' }] }), { status: 200 }))
    const result = await generateAdImage('sk-test', 'a prompt')
    expect(result.base64).toBe('abc123')
    const [, init] = fetchSpy.mock.calls[0]!
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body.output_format).toBe('jpeg')
  })

  // gpt-image-1-mini shut down on 2026-12-01 (OpenAI deprecations page);
  // its listed replacement is GPT-Image-2.6 Sunburst or Flare.
  it('uses GPT-Image-2.6 Flare, never a shut-down model', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: 'x' }] }), { status: 200 }))
    await generateAdImage('sk-test', 'a prompt')
    const body = JSON.parse((fetchSpy.mock.calls[0]![1] as RequestInit).body as string)
    expect(body.model).toBe('gpt-image-2.6-flare')
  })

  it('sends the chosen quality, medium by default', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify({ data: [{ b64_json: 'x' }] }), { status: 200 }))
    await generateAdImage('sk-test', 'a prompt')
    await generateAdImage('sk-test', 'a prompt', 'high')
    const q = fetchSpy.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string).quality)
    expect(q).toEqual(['medium', 'high'])
  })

  it('returns the token usage OpenAI reports, so the real cost can be logged', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ b64_json: 'x' }],
          usage: {
            input_tokens: 120,
            output_tokens: 1800,
            total_tokens: 1920,
            input_tokens_details: { text_tokens: 100, image_tokens: 20 },
          },
        }),
        { status: 200 },
      ),
    )
    const result = await generateAdImage('sk-test', 'a prompt')
    expect(result.usage).toEqual({ textInputTokens: 100, imageInputTokens: 20, outputTokens: 1800 })
  })

  it('generates at the requested size and reports the model used', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: 'x' }] }), { status: 200 }))
    const r = await generateAdImage('sk-test', 'a prompt', 'high', { size: '1024x1280' })
    const body = JSON.parse((fetchSpy.mock.calls[0]![1] as RequestInit).body as string)
    expect(body.size).toBe('1024x1280')
    expect(r.model).toBe('gpt-image-2.6-flare')
  })

  it('with reference images, uses the edits endpoint with Sunburst and sends every image', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: 'x' }] }), { status: 200 }))
    const png = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
    const r = await generateAdImage('sk-test', 'a prompt', 'high', {
      references: [
        { blob: png, filename: 'logo.png' },
        { blob: png, filename: 'captura.png' },
      ],
    })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toMatch(/\/v1\/images\/edits$/)
    const form = (init as RequestInit).body as FormData
    expect(form.get('model')).toBe('gpt-image-2.6-sunburst')
    expect(form.getAll('image[]')).toHaveLength(2)
    expect(form.get('quality')).toBe('high')
    expect(form.get('output_format')).toBe('jpeg')
    expect(r.model).toBe('gpt-image-2.6-sunburst')
  })

  it('returns null usage when OpenAI sends none', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: [{ b64_json: 'x' }] }), { status: 200 }),
    )
    expect((await generateAdImage('sk-test', 'a prompt')).usage).toBeNull()
  })
})
