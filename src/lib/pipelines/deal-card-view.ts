import type { Contact, Deal, Tag } from '@/types'

/**
 * Embed for the Pipelines board: the deal plus its contact and the
 * contact's tags, so the card can show who the customer is.
 */
export const DEAL_BOARD_SELECT =
  '*, contact:contacts(*, contact_tags(tags(*))), assignee:profiles!deals_assigned_to_fkey(*)'

type RawContact = Contact & { contact_tags?: { tags: Tag | null }[] }
type RawDeal = Omit<Deal, 'contact'> & { contact?: RawContact | null }

/** Flatten the embedded `contact_tags(tags(*))` join onto `contact.tags`. */
export function normalizeDeals(rows: RawDeal[]): Deal[] {
  return rows.map((raw) => {
    if (!raw.contact) return raw as Deal
    const { contact_tags, ...contact } = raw.contact
    return {
      ...raw,
      contact: {
        ...contact,
        tags: (contact_tags ?? []).map((ct) => ct.tags).filter((t): t is Tag => Boolean(t)),
      },
    } as Deal
  })
}

const MAX_TAGS = 3

export interface DealCardView {
  /** Main line: contact name, else phone, else the deal title. */
  heading: string
  /** Deal title, only when it adds something the heading doesn't. */
  title: string | null
  /** Phone shown under the name (null when it is already the heading). */
  phone: string | null
  tags: Tag[]
  /** How many more tags than shown. */
  extraTags: number
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase()

export function dealCardView(deal: Deal): DealCardView {
  const contact = deal.contact
  const name = contact?.name?.trim() || null
  const phone = contact?.phone?.trim() || null
  const heading = name || phone || deal.title
  const titleRepeats = same(deal.title, heading) || same(deal.title, name) || same(deal.title, phone)
  const tags = contact?.tags ?? []
  return {
    heading,
    title: titleRepeats ? null : deal.title,
    // Under the name only; when the phone IS the heading, don't repeat it.
    phone: name ? phone : null,
    tags: tags.slice(0, MAX_TAGS),
    extraTags: Math.max(0, tags.length - MAX_TAGS),
  }
}
