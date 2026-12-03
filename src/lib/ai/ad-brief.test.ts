import { describe, expect, it } from 'vitest'
import { buildMediaPath } from '@/lib/storage/upload-media'
import {
  AD_FORMAT_SIZE,
  briefHasTexts,
  briefReady,
  buildArtDirectionPrompt,
  emptyBrief,
  sanitizeBrief,
  sanitizeReferences,
  type AdBrief,
} from './ad-brief'

const CONTIXA: AdBrief = {
  ...emptyBrief(),
  title: 'Cierra el mes con todo en orden',
  highlight: 'en orden',
  subtitle: 'Automatiza tus procesos contables y empieza diciembre con mayor productividad.',
  tagline: 'Plataforma de automatización y gestión contable',
  benefits: ['Comprobantes SUNAT', 'Conciliaciones bancarias', 'Control de inventarios', 'Archivo digital'].map(
    (title) => ({ title, detail: '' }),
  ),
  cta: '',
  layout: 'headline_icons',
  format: 'square',
  scene: 'Contadora peruana sonriendo frente a su laptop en una oficina luminosa con plantas',
  palette: 'verde CONTIXA, verde oscuro y blanco',
}

describe('sanitizeBrief', () => {
  it('fills defaults for anything missing or of the wrong type', () => {
    expect(sanitizeBrief(null)).toEqual(emptyBrief())
    expect(sanitizeBrief({ title: 5, layout: 'neon', format: 'banner', benefits: 'x' })).toEqual(emptyBrief())
  })

  it('trims texts, keeps at most 8 benefits with a title and caps lengths', () => {
    const b = sanitizeBrief({
      title: '  Hola  ',
      benefits: [' a ', '', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 7],
      subtitle: 'x'.repeat(900),
      layout: 'benefits_side',
      format: 'portrait',
    })
    expect(b.title).toBe('Hola')
    expect(b.benefits.map((x) => x.title)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])
    expect(b.subtitle.length).toBeLessThanOrEqual(500)
    expect(b.layout).toBe('benefits_side')
    expect(b.format).toBe('portrait')
  })

  // Seen in production: a 230-character subtitle was cut at 200 and the
  // ad printed "...mejorar la a". The user's text must arrive whole.
  it('keeps a long user text whole, and never cuts in the middle of a word', () => {
    const long =
      'LeadFlow CRM es una plataforma integral de gestión comercial, inteligencia artificial y automatización de ventas, diseñada para ayudar a empresas y emprendedores a optimizar sus procesos, mejorar la atención al cliente e incrementar sus oportunidades comerciales.'
    expect(sanitizeBrief({ subtitle: long }).subtitle).toBe(long)
    const huge = sanitizeBrief({ subtitle: `${long} ${long}` }).subtitle
    expect(`${long} ${long}`.startsWith(huge)).toBe(true)
    expect(`${long} ${long}`.charAt(huge.length)).toMatch(/^[\s,.;]?$/)
  })

  // Like the LeadFlow ad: "Bot 24/7" + "Responde, guía y cierra ventas".
  it('keeps each benefit’s optional short description', () => {
    const b = sanitizeBrief({
      benefits: [{ title: ' Bot 24/7 ', detail: ' Responde y cierra ventas ' }, { title: '', detail: 'sin título' }, { title: 'Catálogo' }],
    })
    expect(b.benefits).toEqual([
      { title: 'Bot 24/7', detail: 'Responde y cierra ventas' },
      { title: 'Catálogo', detail: '' },
    ])
  })
})

describe('sanitizeReferences with real storage paths', () => {
  // uploadAccountMedia stores under "account-<id>/..." (buildMediaPath):
  // requiring "<id>/" silently dropped every real upload, so the logo
  // never reached the image model.
  it('accepts the account-<id>/ paths uploads actually get', () => {
    const path = buildMediaPath('acct-1', 'Contixa.png', 1, undefined)
    expect(sanitizeReferences([{ path, role: 'logo' }], 'acct-1')).toEqual([{ path, role: 'logo' }])
    expect(sanitizeReferences([{ path: 'account-acct-2/x.png', role: 'logo' }], 'acct-1')).toEqual([])
  })
})

describe('sanitizeReferences', () => {
  it('keeps only this account’s paths, known roles, and at most 3', () => {
    const refs = sanitizeReferences(
      [
        { path: 'account-acct-1/generated/logo.png', role: 'logo' },
        { path: 'account-other-acct/x.png', role: 'product' },
        { path: 'account-acct-1/../other/x.png', role: 'style' },
        { path: 'account-acct-1/a.png', role: 'banana' },
        { path: 'account-acct-1/b.png', role: 'product' },
        { path: 'account-acct-1/c.png', role: 'style' },
        { path: 'account-acct-1/d.png', role: 'person' },
      ],
      'acct-1',
    )
    expect(refs).toEqual([
      { path: 'account-acct-1/generated/logo.png', role: 'logo' },
      { path: 'account-acct-1/b.png', role: 'product' },
      { path: 'account-acct-1/c.png', role: 'style' },
    ])
  })
})

describe('briefReady', () => {
  it('needs a scene, and a title unless the layout is free', () => {
    expect(briefReady(emptyBrief())).toBe(false)
    expect(briefReady({ ...CONTIXA, title: '' })).toBe(false)
    expect(briefReady({ ...CONTIXA, scene: '' })).toBe(false)
    expect(briefReady(CONTIXA)).toBe(true)
    expect(briefReady({ ...emptyBrief(), layout: 'free', scene: 'una oficina' })).toBe(true)
  })
})

describe('buildArtDirectionPrompt', () => {
  const product = { name: 'CONTIXA', description: 'software contable' }

  it('asks for every brief text verbatim, in quotes', () => {
    const p = buildArtDirectionPrompt(CONTIXA, [], product)
    for (const text of [CONTIXA.title, CONTIXA.subtitle, CONTIXA.tagline, ...CONTIXA.benefits.map((b) => b.title)]) {
      expect(p).toContain(`"${text}"`)
    }
    expect(p).toMatch(/EXACTAMENTE/)
    expect(p).toMatch(/"en orden"[^.]*(color|resalt)/i)
  })

  it('describes the chosen layout, scene, palette and format', () => {
    const p = buildArtDirectionPrompt(CONTIXA, [], product)
    expect(p).toContain(CONTIXA.scene)
    expect(p).toContain(CONTIXA.palette)
    expect(p).toMatch(/1:1/)
    expect(p).toMatch(/íconos?/i)
    expect(p).toContain('CONTIXA')
    expect(buildArtDirectionPrompt({ ...CONTIXA, format: 'portrait' }, [], product)).toMatch(/4:5/)
  })

  it('tells how to use each attached image, numbered in upload order', () => {
    const p = buildArtDirectionPrompt(CONTIXA, ['logo', 'style'], product)
    expect(p).toMatch(/[Ii]magen 1[^.]*logo[^.]*(sin redibujar|exactamente)/)
    expect(p).toMatch(/[Ii]magen 2[^.]*estilo[^.]*no copies/i)
  })

  it('takes the colors from the logo when no palette was given', () => {
    const p = buildArtDirectionPrompt({ ...CONTIXA, palette: '' }, ['logo'], product)
    expect(p).toMatch(/colores del logo/i)
  })

  it('keeps the image free of text when the brief has no texts', () => {
    const noText = { ...emptyBrief(), layout: 'free' as const, scene: 'oficina' }
    expect(briefHasTexts(noText)).toBe(false)
    expect(buildArtDirectionPrompt(noText, [], null)).toMatch(/no incluyas[^.]*texto/i)
    // ...but the attached logo's own lettering is still allowed.
    expect(buildArtDirectionPrompt(noText, ['logo'], null)).toMatch(/aparte del logo adjunto/i)
  })

  it('lays out benefits with descriptions as icon cards in a grid, with their exact descriptions', () => {
    const benefits = Array.from({ length: 8 }, (_, i) => ({ title: `Beneficio ${i + 1}`, detail: `Detalle ${i + 1}` }))
    const p = buildArtDirectionPrompt({ ...CONTIXA, benefits }, [], product)
    expect(p).toContain('"Beneficio 8" con la descripción "Detalle 8"')
    expect(p).toMatch(/tarjetas[^.]*grilla de 4 columnas[^.]*descripción/i)
  })

  it('puts the closing text in a wide band at the bottom', () => {
    const p = buildArtDirectionPrompt({ ...CONTIXA, cta: 'LeadFlow CRM | Tu WhatsApp más seguro' }, [], product)
    expect(p).toMatch(/[Bb]anda final[^.]*"LeadFlow CRM \| Tu WhatsApp más seguro"/)
  })

  // 1024px looked pixelated once Facebook (1080px feed) upscaled and
  // recompressed it. Above 1080 on the short edge, multiples of 16, and
  // within OpenAI's non-experimental range (≤ 2560x1440 total pixels).
  it('maps formats to sizes sharper than the 1080px feed, within OpenAI’s rules', () => {
    expect(AD_FORMAT_SIZE.square).toBe('1536x1536')
    expect(AD_FORMAT_SIZE.portrait).toBe('1536x1920')
    for (const size of Object.values(AD_FORMAT_SIZE)) {
      const [w, h] = size.split('x').map(Number)
      expect(w % 16 + (h % 16)).toBe(0)
      expect(Math.min(w, h)).toBeGreaterThan(1080)
      expect(w * h).toBeLessThanOrEqual(2560 * 1440)
    }
  })
})
