import { describe, expect, it } from 'vitest'
import { buildProspectSendParams, renderTemplateBody, templateForOffer, validateCampaignTemplate } from './template-params'

const BODY_A =
  'Hola, {{1}} 👋 Vimos que tienen {{2}} ⭐ en Google, ¡felicitaciones! Somos Solmit. ¿Le muestro en 2 minutos cómo funcionaría?'
const QR = (text: string) => ({ type: 'QUICK_REPLY', text })

const TEMPLATE_A = {
  status: 'APPROVED',
  category: 'MARKETING',
  body_text: BODY_A,
  buttons: [QR('Sí, quiero ver'), QR('No, gracias')],
}

describe('validateCampaignTemplate', () => {
  it('accepts an approved marketing template with two quick replies', () => {
    expect(validateCampaignTemplate(TEMPLATE_A)).toEqual({ ok: true, usesRating: true })
    expect(validateCampaignTemplate({ ...TEMPLATE_A, status: 'approved', body_text: 'Hola {{1}}' })).toEqual({
      ok: true,
      usesRating: false,
    })
  })

  it('names what is wrong', () => {
    expect(validateCampaignTemplate({ ...TEMPLATE_A, status: 'PENDING' })).toEqual({ ok: false, reason: 'not_approved' })
    expect(validateCampaignTemplate({ ...TEMPLATE_A, category: 'UTILITY' })).toEqual({ ok: false, reason: 'not_marketing' })
    expect(validateCampaignTemplate({ ...TEMPLATE_A, buttons: [QR('Sí')] })).toEqual({
      ok: false,
      reason: 'needs_two_quick_replies',
    })
    expect(validateCampaignTemplate({ ...TEMPLATE_A, buttons: null })).toEqual({ ok: false, reason: 'needs_two_quick_replies' })
    expect(validateCampaignTemplate({ ...TEMPLATE_A, body_text: 'Hola {{1}} {{2}} {{3}}' })).toEqual({
      ok: false,
      reason: 'too_many_variables',
    })
  })
})

describe('buildProspectSendParams', () => {
  it('puts the name and rating in the body and the YES/NO payloads on the first two quick replies', () => {
    const template = { ...TEMPLATE_A, buttons: [{ type: 'URL', text: 'Web' }, QR('Sí'), QR('No')] }
    expect(buildProspectSendParams(template, { id: 'p1', name: 'Barba Negra', rating: 4.7 })).toEqual({
      body: ['Barba Negra', '4.7'],
      buttonParams: { 1: 'PROSPECT_YES:p1', 2: 'PROSPECT_NO:p1' },
    })
  })

  it('formats the rating with one decimal', () => {
    expect(buildProspectSendParams(TEMPLATE_A, { id: 'p1', name: 'X', rating: 5 })?.body).toEqual(['X', '5.0'])
  })

  it('cannot send a rating template to a prospect without a rating', () => {
    expect(buildProspectSendParams(TEMPLATE_A, { id: 'p1', name: 'X', rating: null })).toBeNull()
  })

  // The rating template congratulates the stars: never to a 3.5 ⭐ business.
  it('cannot send a rating template to a prospect rated below 4.0', () => {
    expect(buildProspectSendParams(TEMPLATE_A, { id: 'p1', name: 'X', rating: 3.9 })).toBeNull()
    expect(buildProspectSendParams(TEMPLATE_A, { id: 'p1', name: 'X', rating: 4.0 })?.body).toEqual(['X', '4.0'])
  })

  it('sends only the name when the template has a single variable', () => {
    expect(
      buildProspectSendParams({ ...TEMPLATE_A, body_text: 'Hola {{1}}' }, { id: 'p1', name: 'X', rating: null })?.body,
    ).toEqual(['X'])
  })
})

describe('templateForOffer', () => {
  const web = { ...TEMPLATE_A, name: 'prospeccion_web', body_text: 'Hola {{1}}, sin web' }
  const auto = { ...TEMPLATE_A, name: 'prospeccion_automatizacion', body_text: 'Hola {{1}}, {{2}} ⭐' }

  it('picks the template named after the offer', () => {
    expect(templateForOffer([web, auto], 'web')?.name).toBe('prospeccion_web')
    expect(templateForOffer([web, auto], 'automation')?.name).toBe('prospeccion_automatizacion')
  })

  it('otherwise the one with the rating for automation and without it for a website', () => {
    const a = { ...auto, name: 'promo_a' }
    const w = { ...web, name: 'promo_b' }
    expect(templateForOffer([w, a], 'automation')?.name).toBe('promo_a')
    expect(templateForOffer([a, w], 'web')?.name).toBe('promo_b')
    expect(templateForOffer([], 'web')).toBeNull()
  })
})

describe('renderTemplateBody', () => {
  it('fills the variables in order', () => {
    expect(renderTemplateBody('Hola {{1}} {{2}}⭐', ['A', '4.7'])).toBe('Hola A 4.7⭐')
    expect(renderTemplateBody('Hola {{1}} {{2}}', ['A'])).toBe('Hola A {{2}}')
  })
})
