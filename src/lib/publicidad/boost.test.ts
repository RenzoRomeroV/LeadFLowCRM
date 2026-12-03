import { describe, expect, it } from 'vitest'
import { AD_CENTER_URL, facebookPostUrl, matchBoostedPost, postAdKey, refCodeInAdText } from './boost'

describe('postAdKey', () => {
  it('uses the reference code, the same key the WhatsApp link attribution uses', () => {
    expect(postAdKey({ id: 'p-1', ref_code: 'P7F3K2' })).toBe('post:P7F3K2')
  })

  it('falls back to the post id when the post has no code', () => {
    expect(postAdKey({ id: 'p-1', ref_code: null })).toBe('post-id:p-1')
  })
})

describe('facebookPostUrl', () => {
  it('opens the published post (where Facebook shows "Promocionar publicación")', () => {
    expect(facebookPostUrl('123_456')).toBe('https://www.facebook.com/123_456')
  })

  it('is null when the post was not published to Facebook', () => {
    expect(facebookPostUrl(null)).toBeNull()
    expect(facebookPostUrl('')).toBeNull()
  })

  it('points Instagram-only posts to the Meta ad center', () => {
    expect(AD_CENTER_URL).toMatch(/^https:\/\/business\.facebook\.com\//)
  })
})

describe('refCodeInAdText', () => {
  it('finds the code inside the published wa.me link (URL-encoded)', () => {
    const caption =
      'Cierre de mes sin estrés\n\n💬 Escríbenos por WhatsApp: https://wa.me/51980740893?text=Hola%2C%20vi%20su%20publicaci%C3%B3n%20y%20quiero%20m%C3%A1s%20informaci%C3%B3n%20(ref.%20P7F3K2)'
    expect(refCodeInAdText(caption)).toBe('P7F3K2')
  })

  it('finds the plain code of an Instagram caption', () => {
    expect(refCodeInAdText('Escríbenos al +51 980 y menciona el código PAB3CD')).toBe('PAB3CD')
  })

  it('survives a malformed escape', () => {
    expect(refCodeInAdText('100% real %E0%A4%A (ref. P7F3K2)')).toBe('P7F3K2')
  })

  it('is null without a code', () => {
    expect(refCodeInAdText('Oferta de verano')).toBeNull()
    expect(refCodeInAdText(null)).toBeNull()
  })
})

describe('matchBoostedPost', () => {
  const posts = [
    { id: 'p-1', ref_code: 'P7F3K2', body: 'Cierre de mes con CONTIXA: automatiza tus procesos contables y emplea tu tiempo mejor.' },
    { id: 'p-2', ref_code: null, body: 'Un nuevo mes, una mejor forma de hacer contabilidad con nuestro sistema.' },
  ]

  it('matches the ad to its post by the code in the ad text', () => {
    const ad = { body: 'texto… (ref. P7F3K2)', headline: null }
    expect(matchBoostedPost(ad, posts)?.id).toBe('p-1')
  })

  it('matches by the start of the caption when the code was cut off', () => {
    const ad = { body: 'Un nuevo mes, una mejor forma de hacer contabilidad con nuestro…', headline: 'Contixa' }
    expect(matchBoostedPost(ad, posts)?.id).toBe('p-2')
  })

  it('ignores spacing and case differences', () => {
    const ad = { body: '  UN NUEVO MES,   una mejor forma de hacer\ncontabilidad', headline: null }
    expect(matchBoostedPost(ad, posts)?.id).toBe('p-2')
  })

  it('does not guess from a short or unrelated text', () => {
    expect(matchBoostedPost({ body: 'Un nuevo mes', headline: null }, posts)).toBeNull()
    expect(matchBoostedPost({ body: 'Promoción de verano en zapatillas deportivas para toda la familia', headline: null }, posts)).toBeNull()
    expect(matchBoostedPost({ body: null, headline: null }, posts)).toBeNull()
  })

  it('does not match a code that belongs to no post of the account', () => {
    expect(matchBoostedPost({ body: '(ref. PZZ9ZZ)', headline: null }, posts)).toBeNull()
  })
})
