import { describe, expect, it } from 'vitest'
import { dealCardView, normalizeDeals } from './deal-card-view'
import type { Deal, Tag } from '@/types'

const tag = (name: string): Tag => ({ id: name, user_id: 'u', name, color: '#22c55e', created_at: '' })

const deal = (over: Partial<Deal> = {}): Deal =>
  ({
    id: 'd1',
    user_id: 'u',
    pipeline_id: 'p',
    stage_id: 's',
    contact_id: 'c1',
    title: '~renrv',
    value: 0,
    status: 'open',
    ai_stage_locked: false,
    created_at: '',
    updated_at: '',
    contact: { id: 'c1', name: '~renrv', phone: '51980740893', tags: [] },
    ...over,
  }) as unknown as Deal

// The card leads with the customer (avatar, name, number, tags); the deal
// title only shows when it says something the contact name doesn't.
describe('dealCardView', () => {
  it('leads with the contact name and phone', () => {
    const v = dealCardView(deal())
    expect(v.heading).toBe('~renrv')
    expect(v.phone).toBe('51980740893')
  })

  it('hides the deal title when it just repeats the contact name (bot-created deals)', () => {
    expect(dealCardView(deal({ title: '  ~RENRV ' })).title).toBeNull()
    expect(dealCardView(deal({ title: '51980740893' })).title).toBeNull()
  })

  it('shows a real deal title under the name', () => {
    expect(dealCardView(deal({ title: 'Plan Pro anual' })).title).toBe('Plan Pro anual')
  })

  it('falls back to the phone, then to the deal title, when the contact has no name', () => {
    const phoneOnly = dealCardView(deal({ contact: { id: 'c1', phone: '519', tags: [] } as never }))
    expect(phoneOnly.heading).toBe('519')
    expect(phoneOnly.phone).toBeNull() // not repeated under the heading
    const noContact = dealCardView(deal({ contact: undefined, title: 'Venta web' }))
    expect(noContact.heading).toBe('Venta web')
    expect(noContact.title).toBeNull()
    expect(noContact.phone).toBeNull()
  })

  it('shows at most 3 tags and counts the rest', () => {
    const v = dealCardView(
      deal({ contact: { id: 'c1', name: 'Ana', phone: '1', tags: ['a', 'b', 'c', 'd', 'e'].map(tag) } as never }),
    )
    expect(v.tags.map((t) => t.name)).toEqual(['a', 'b', 'c'])
    expect(v.extraTags).toBe(2)
  })
})

describe('normalizeDeals', () => {
  it('flattens the embedded contact_tags join onto contact.tags', () => {
    const [d] = normalizeDeals([
      { ...deal(), contact: { id: 'c1', name: 'Ana', contact_tags: [{ tags: tag('VIP') }, { tags: null }] } },
    ] as never)
    expect(d.contact?.tags?.map((t) => t.name)).toEqual(['VIP'])
    expect((d.contact as unknown as Record<string, unknown>).contact_tags).toBeUndefined()
  })

  it('passes deals without a contact through', () => {
    const [d] = normalizeDeals([{ ...deal(), contact: null }] as never)
    expect(d.contact).toBeNull()
  })
})
