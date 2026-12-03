/**
 * "No, gracias" is final: the phone goes to prospect_opt_outs (checked
 * before every prospecting send and at import) and, when it is a CRM
 * contact, it gets the "No contactar" tag so Difusiones can exclude it
 * with the existing tag filter. Best effort: never throws.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveImportTagIds } from '@/lib/contacts/resolve-import-tags'
import { addContactTagAndDispatch } from '@/lib/contacts/tag-events'

export const NO_CONTACT_TAG = 'No contactar'
export const PROSPECT_TAG = 'Prospección'

export async function tagContact(
  db: SupabaseClient,
  args: { accountId: string; contactId: string; userId: string; tagName: string },
): Promise<void> {
  try {
    const { tagIdByKey } = await resolveImportTagIds(db, {
      accountId: args.accountId,
      userId: args.userId,
      tagNames: [args.tagName],
      canCreateTags: true,
    })
    const tagId = tagIdByKey.get(args.tagName.toLowerCase())
    if (tagId) await addContactTagAndDispatch({ db, accountId: args.accountId, contactId: args.contactId, tagId })
  } catch (err) {
    console.error('[prospecting] tag failed:', err)
  }
}

export async function optOutProspect(
  db: SupabaseClient,
  args: {
    accountId: string
    phoneNormalized: string | null
    contactId: string | null
    reason: 'button' | 'text' | 'call'
    userId: string
  },
): Promise<void> {
  try {
    if (args.phoneNormalized) {
      const { error } = await db
        .from('prospect_opt_outs')
        .upsert(
          { account_id: args.accountId, phone_normalized: args.phoneNormalized, reason: args.reason },
          { onConflict: 'account_id,phone_normalized', ignoreDuplicates: true },
        )
      if (error) console.error('[prospecting] opt-out insert failed:', error.message)
    }
    if (args.contactId) {
      await tagContact(db, { accountId: args.accountId, contactId: args.contactId, userId: args.userId, tagName: NO_CONTACT_TAG })
    }
  } catch (err) {
    console.error('[prospecting] opt-out failed:', err)
  }
}
