import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  formatMentions,
  formatPrice,
  formatSkipped,
  parsePriceInput,
  priceSourceLabelKey,
  PRICE_SOURCES,
  SKIP_REASONS,
  scanOutcomeKey,
  shouldOfferUpdateEverywhere,
  skipReasonKey,
} from './ui-helpers'
import type { PriceConflict } from '@/types'

const conflict = (over: Partial<PriceConflict> = {}): PriceConflict => ({
  id: 'c1',
  account_id: 'a',
  product_id: 'p',
  product_name: 'Pollo',
  product_price: 10,
  mentions: [
    { source: 'knowledge', document_id: 'd1', price: 12.5, excerpt: 'Pollo S/ 12.50' },
    { source: 'instructions', document_id: null, price: 12, excerpt: 'Pollo S/ 12' },
    { source: 'knowledge', document_id: 'd2', price: 12.5, excerpt: 'Pollo 12.50' },
  ],
  status: 'open',
  resolved_price: null,
  resolved_by: null,
  created_at: '',
  updated_at: '',
  ...over,
})

describe('formatMentions', () => {
  it('formats mentions grouped by source with the products price last', () => {
    expect(formatMentions(conflict())).toEqual([
      { source: 'instructions', prices: [12] },
      { source: 'knowledge', prices: [12.5] },
      { source: 'products', prices: [10] },
    ])
  })

  it('omits the products entry when the product has no price', () => {
    const r = formatMentions(conflict({ product_price: null }))
    expect(r.map((e) => e.source)).toEqual(['instructions', 'knowledge'])
  })
})

describe('priceSourceLabelKey', () => {
  it('labels every source in es and en', () => {
    for (const lang of ['es', 'en']) {
      const json = JSON.parse(readFileSync(join(process.cwd(), 'messages', `${lang}.json`), 'utf8'))
      for (const s of PRICE_SOURCES) {
        const path = priceSourceLabelKey(s).split('.')
        let node: unknown = json
        for (const p of path) node = (node as Record<string, unknown> | undefined)?.[p]
        expect(typeof node, `${lang}:${s}`).toBe('string')
      }
    }
  })
})

describe('parsePriceInput', () => {
  it('accepts plain and comma decimals', () => {
    expect(parsePriceInput('12')).toBe(12)
    expect(parsePriceInput(' 12,5 ')).toBe(12.5)
    expect(parsePriceInput('10.99')).toBe(10.99)
  })
  it('rejects hex, exponent, empty, zero and negatives', () => {
    for (const bad of ['0x10', '1e3', '', '  ', '0', '0.00', '-5', 'abc', '1.234', 'Infinity']) {
      expect(parsePriceInput(bad), bad).toBeNull()
    }
  })
})

describe('formatPrice', () => {
  it('shows whole numbers bare and decimals with two places', () => {
    expect(formatPrice(12)).toBe('S/ 12')
    expect(formatPrice(12.5)).toBe('S/ 12.50')
  })
})

describe('formatSkipped', () => {
  const labels = { source: (s: string) => `src:${s}`, reason: (k: string) => `r:${k}` }
  it('names product, source and reason; unknown reasons become generic', () => {
    expect(
      formatSkipped(
        [
          { source: 'instructions', reason: 'excerpt_not_found' },
          { source: 'knowledge', documentId: 'd', reason: 'weird' },
        ],
        'Pollo',
        labels,
      ),
    ).toEqual(['Pollo - src:instructions (r:excerpt_not_found)', 'Pollo - src:knowledge (r:generic)'])
    expect(skipReasonKey('nope')).toBe('generic')
  })
  it('has a label for every skip reason and generic in es and en', () => {
    for (const lang of ['es', 'en']) {
      const json = JSON.parse(readFileSync(join(process.cwd(), 'messages', `${lang}.json`), 'utf8'))
      const reasons = json.Agents.prices.panel.reasons
      for (const r of [...SKIP_REASONS, 'generic']) expect(typeof reasons[r], `${lang}:${r}`).toBe('string')
    }
  })
})

describe('scanOutcomeKey', () => {
  it('maps each scan response to its own message', () => {
    expect(scanOutcomeKey(false, { error: 'scan_failed' })).toBe('scanError')
    expect(scanOutcomeKey(false, {})).toBe('scanFailed')
    expect(scanOutcomeKey(true, { skipped: 'ai_inactive' })).toBe('scanSkipped')
    expect(scanOutcomeKey(true, { skipped: 'not_enabled' })).toBe('scanNotEnabled')
    expect(scanOutcomeKey(true, { skipped: 'cooldown' })).toBe('scanCooldown')
    expect(scanOutcomeKey(true, { open: 1, resolved: 0 })).toBeNull()
  })
  it('has every scan message in es and en', () => {
    for (const lang of ['es', 'en']) {
      const json = JSON.parse(readFileSync(join(process.cwd(), 'messages', `${lang}.json`), 'utf8'))
      for (const k of ['scanSkipped', 'scanNotEnabled', 'scanCooldown', 'scanError', 'scanFailed'])
        expect(typeof json.Agents.prices.panel[k], `${lang}:${k}`).toBe('string')
    }
  })
})

describe('shouldOfferUpdateEverywhere', () => {
  it('is admin-only and needs a conflict', () => {
    expect(shouldOfferUpdateEverywhere(true, 'c1')).toBe(true)
    expect(shouldOfferUpdateEverywhere(false, 'c1')).toBe(false)
    expect(shouldOfferUpdateEverywhere(true, null)).toBe(false)
  })
})
