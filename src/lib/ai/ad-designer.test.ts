import { describe, expect, it } from 'vitest'
import { emptyBrief } from './ad-brief'
import { buildDesignerSystemPrompt, buildDesignerTurn, parseDesignerResponse } from './ad-designer'

const proposal = {
  reply: 'Te propongo este diseño. ¿Tienes el logo?',
  brief: {
    title: 'Cierra el mes con todo en orden',
    highlight: 'en orden',
    layout: 'headline_icons',
    scene: 'Contadora sonriendo con laptop',
    benefits: ['Comprobantes SUNAT'],
  },
  ready: true,
}

describe('parseDesignerResponse', () => {
  it('reads a fenced JSON answer into a sanitized brief', () => {
    const r = parseDesignerResponse('```json\n' + JSON.stringify(proposal) + '\n```', emptyBrief())
    expect(r.reply).toBe(proposal.reply)
    expect(r.brief.title).toBe('Cierra el mes con todo en orden')
    expect(r.brief.benefits).toEqual([{ title: 'Comprobantes SUNAT', detail: '' }])
    expect(r.ready).toBe(true)
  })

  it('is never ready when the brief lacks the minimum, whatever the model says', () => {
    const r = parseDesignerResponse(JSON.stringify({ reply: 'listo', brief: { title: 'x' }, ready: true }), emptyBrief())
    expect(r.ready).toBe(false)
  })

  it('keeps the previous brief and shows the raw text when the answer is not JSON', () => {
    const prev = { ...emptyBrief(), title: 'Anterior' }
    const r = parseDesignerResponse('Claro, ¿qué colores usa tu marca?', prev)
    expect(r.brief).toEqual(prev)
    expect(r.reply).toBe('Claro, ¿qué colores usa tu marca?')
    expect(r.ready).toBe(false)
  })
})

describe('buildDesignerSystemPrompt', () => {
  it('acts as a senior designer that answers JSON only and respects the user’s texts', () => {
    const p = buildDesignerSystemPrompt({ name: 'CONTIXA', description: 'software contable' }, ['logo'])
    expect(p).toMatch(/diseñador gráfico/i)
    expect(p).toMatch(/JSON/)
    expect(p).toContain('CONTIXA')
    expect(p).toMatch(/logo/i)
    expect(p).toMatch(/exact/i)
    expect(p).toMatch(/headline_icons/)
    expect(p).toMatch(/no inventes[^.]*(teléfono|precio)/i)
  })

  it('asks for benefits as title + optional short description, and a closing band', () => {
    const p = buildDesignerSystemPrompt(null, [])
    expect(p).toContain('"benefits": [{"title": "", "detail": ""}]')
    expect(p).toMatch(/banda final/i)
  })

  // Seen in production: "Solo necesito confirmar un detalle" — without
  // ever saying which one.
  it('requires every question to be written out in the reply', () => {
    const p = buildDesignerSystemPrompt(null, [])
    expect(p).toMatch(/pregunta[^.]*escrita completa[^.]*"reply"/i)
  })
})

describe('buildDesignerTurn', () => {
  it('gives the model the idea and the brief as the user left it (their edits win)', () => {
    const brief = { ...emptyBrief(), title: 'Mi título' }
    const msgs = buildDesignerTurn('Cierre de mes', brief, [{ role: 'user', content: 'agrega demo gratis' }])
    expect(msgs[0].role).toBe('user')
    expect(msgs[0].content).toContain('Cierre de mes')
    expect(msgs.at(-1)!.content).toContain('agrega demo gratis')
    expect(msgs.at(-1)!.content).toContain('"title":"Mi título"')
  })

  it('opens with a first proposal when there is no conversation yet', () => {
    const msgs = buildDesignerTurn('Cierre de mes', emptyBrief(), [])
    expect(msgs).toHaveLength(1)
    expect(msgs[0].content).toMatch(/propuesta/i)
  })
})
