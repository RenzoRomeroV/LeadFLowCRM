import { describe, expect, it } from 'vitest'
import { buildSystemPrompt } from './defaults'

describe('buildSystemPrompt — availabilityText (RQ2026-1002 Fase D)', () => {
  it('omits any booking instructions when availabilityText is not passed', () => {
    const prompt = buildSystemPrompt({ userPrompt: null, mode: 'auto_reply' })
    expect(prompt.toLowerCase()).not.toContain('book_appointment')
  })

  it('includes the availability text and the tool-use instruction when passed', () => {
    const prompt = buildSystemPrompt({
      userPrompt: null,
      mode: 'auto_reply',
      availabilityText: 'Business hours: Monday, 09:00-18:00 (America/Lima).',
    })
    expect(prompt).toContain('Business hours: Monday, 09:00-18:00 (America/Lima).')
    expect(prompt).toContain('book_appointment')
  })

  it('never includes booking text in draft mode even if passed (defensive — callers should not pass it there)', () => {
    const prompt = buildSystemPrompt({
      userPrompt: null,
      mode: 'draft',
      availabilityText: 'Business hours: Monday, 09:00-18:00.',
    })
    expect(prompt.toLowerCase()).not.toContain('book_appointment')
  })
})

describe('buildSystemPrompt — where the customer came from', () => {
  it('includes the ad/post context when the conversation came from one', () => {
    const adContextText = 'Origen del cliente: llegó desde una publicidad («Publicación: LeadFlow CRM»).'
    expect(buildSystemPrompt({ userPrompt: null, mode: 'auto_reply', adContextText })).toContain(adContextText)
    expect(buildSystemPrompt({ userPrompt: null, mode: 'draft', adContextText })).toContain(adContextText)
    expect(buildSystemPrompt({ userPrompt: null, mode: 'auto_reply' })).not.toContain('Origen del cliente')
  })
})

describe('buildSystemPrompt — knowledge base vs. official products list', () => {
  const knowledge = ['Atendemos de lunes a viernes.']

  it('says the official products list is authoritative for prices when products are passed', () => {
    const prompt = buildSystemPrompt({
      userPrompt: null,
      mode: 'auto_reply',
      knowledge,
      productsText: 'Productos y servicios del negocio.\n- Corte: S/ 10.00 (PEN)',
    })
    expect(prompt).toContain('for prices, the official products list is authoritative')
  })

  it('keeps the plain knowledge-base fallback when there is no products list', () => {
    const prompt = buildSystemPrompt({ userPrompt: null, mode: 'auto_reply', knowledge })
    expect(prompt).not.toContain('official products list')
    expect(prompt).toContain('[[HANDOFF]]')
  })
})
