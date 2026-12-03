import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDb } from './__fixtures__/fake-db'

const h = vi.hoisted(() => ({ resolveImportTagIds: vi.fn(), addContactTagAndDispatch: vi.fn() }))
vi.mock('@/lib/contacts/resolve-import-tags', () => ({ resolveImportTagIds: h.resolveImportTagIds }))
vi.mock('@/lib/contacts/tag-events', () => ({ addContactTagAndDispatch: h.addContactTagAndDispatch }))

import { NO_CONTACT_TAG, PROSPECT_TAG, optOutProspect, tagContact } from './opt-out'

beforeEach(() => {
  h.resolveImportTagIds.mockReset()
  h.addContactTagAndDispatch.mockReset()
  h.resolveImportTagIds.mockImplementation(async (_db, p: { tagNames: string[] }) => ({
    tagIdByKey: new Map(p.tagNames.map((n) => [n.toLowerCase(), `tag-${n}`])),
    skippedNames: [],
  }))
  h.addContactTagAndDispatch.mockResolvedValue({ added: true, dispatched: true })
})

describe('optOutProspect', () => {
  it('records the phone forever and tags the contact "No contactar"', async () => {
    expect(NO_CONTACT_TAG).toBe('No contactar')
    expect(PROSPECT_TAG).toBe('Prospección')
    const { db, find } = fakeDb()
    await optOutProspect(db as never, { accountId: 'a', phoneNormalized: '51933333333', contactId: 'c1', reason: 'button', userId: 'u' })
    const upsert = find('prospect_opt_outs', 'upsert')[0]!
    expect(upsert.payload).toEqual({ account_id: 'a', phone_normalized: '51933333333', reason: 'button' })
    expect(h.addContactTagAndDispatch).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'a', contactId: 'c1', tagId: 'tag-No contactar' }),
    )
  })

  it('does not touch tags without a contact, and never throws', async () => {
    const { db } = fakeDb(() => ({ error: { message: 'boom' } }))
    await expect(
      optOutProspect(db as never, { accountId: 'a', phoneNormalized: '51933333333', contactId: null, reason: 'call', userId: 'u' }),
    ).resolves.toBeUndefined()
    expect(h.addContactTagAndDispatch).not.toHaveBeenCalled()
  })
})

describe('tagContact', () => {
  it('creates the tag if needed and adds it once', async () => {
    const { db } = fakeDb()
    await tagContact(db as never, { accountId: 'a', contactId: 'c1', userId: 'u', tagName: 'Prospección' })
    expect(h.resolveImportTagIds).toHaveBeenCalledWith(db, expect.objectContaining({ tagNames: ['Prospección'], canCreateTags: true }))
    expect(h.addContactTagAndDispatch).toHaveBeenCalledWith(expect.objectContaining({ tagId: 'tag-Prospección' }))
  })
})
