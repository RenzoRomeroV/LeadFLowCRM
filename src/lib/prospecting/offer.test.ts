import { describe, expect, it } from 'vitest'
import { MIN_RATING, decideOffer } from './offer'

describe('decideOffer (spec decision 8.7)', () => {
  it('offers a website to a business without one, whatever its rating', () => {
    expect(decideOffer({ website: null, rating: 2.1, reviews: 3 })).toEqual({ offer: 'web', route: 'whatsapp' })
    expect(decideOffer({ website: '', rating: null, reviews: null })).toEqual({ offer: 'web', route: 'whatsapp' })
  })

  it('offers automation to a well-rated business with a website', () => {
    expect(MIN_RATING).toBe(4.0)
    expect(decideOffer({ website: 'https://x.pe', rating: 4.0, reviews: 20 })).toEqual({
      offer: 'automation',
      route: 'whatsapp',
    })
  })

  // A mobile always gets WhatsApp (user decision 2026-12-02): a website with
  // a low or missing rating is still offered automation; the template that
  // congratulates the rating is never sent to it (template-params).
  it('keeps a business with a website but a low or missing rating on WhatsApp', () => {
    expect(decideOffer({ website: 'https://x.pe', rating: 3.9, reviews: 500 })).toEqual({
      offer: 'automation',
      route: 'whatsapp',
    })
    expect(decideOffer({ website: 'https://x.pe', rating: 4.8, reviews: 19 }).route).toBe('whatsapp')
    expect(decideOffer({ website: 'https://x.pe', rating: null, reviews: null }).route).toBe('whatsapp')
  })
})
