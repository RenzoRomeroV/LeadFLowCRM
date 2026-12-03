import { describe, expect, it } from 'vitest'
import { buildAdCaptionSystemPrompt } from './ad-caption'

describe('buildAdCaptionSystemPrompt', () => {
  it('sets the core copywriting rules regardless of product', () => {
    const prompt = buildAdCaptionSystemPrompt(null)
    expect(prompt).toMatch(/3.?4 líneas/i)
    expect(prompt).toMatch(/emoji/i)
    expect(prompt).toMatch(/whatsapp/i)
  })

  it('never invents a link when there is no product', () => {
    const prompt = buildAdCaptionSystemPrompt(null)
    expect(prompt).toMatch(/no inventes (un )?enlace/i)
  })

  it('anchors the copy to the real product name and price when given', () => {
    const prompt = buildAdCaptionSystemPrompt({
      name: 'Combo familiar',
      description: '4 hamburguesas + papas + gaseosa',
      price: 49.9,
      currency: 'PEN',
    })
    expect(prompt).toContain('Combo familiar')
    expect(prompt).toContain('4 hamburguesas + papas + gaseosa')
    expect(prompt).toContain('49.9')
    expect(prompt).toContain('PEN')
  })

  it('omits the price line when the product has no price', () => {
    const prompt = buildAdCaptionSystemPrompt({
      name: 'Combo familiar',
      description: null,
      price: null,
      currency: 'PEN',
    })
    expect(prompt).toContain('Combo familiar')
    expect(prompt).not.toContain('PEN')
  })

  it('still produces a usable prompt for a product with only a name', () => {
    const prompt = buildAdCaptionSystemPrompt({
      name: 'Combo familiar',
      description: null,
      price: null,
      currency: 'PEN',
    })
    expect(prompt.length).toBeGreaterThan(20)
  })
})
