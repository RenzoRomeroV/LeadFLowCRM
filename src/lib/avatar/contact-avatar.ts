import { createAvatar } from '@dicebear/core'
import * as notionists from '@dicebear/notionists'

/**
 * Illustrated contact avatars. WhatsApp/Meta never give us the customer's
 * photo, so instead of a bare initial every contact gets a "Notionists"
 * drawing (DiceBear, artwork CC0). It is generated locally — no contact data
 * is sent anywhere — and seeded so the same contact always gets the same face.
 */

// Soft pastel backgrounds that read well in light and dark mode.
const BACKGROUNDS = ['b6e3f4', 'c0aede', 'd1d4f9', 'ffd5dc', 'ffdfbf', 'c8f0e6']

export interface AvatarContact {
  phone?: string | null
  id?: string | null
  name?: string | null
}

/** Phone first: it is the one key every screen has (the dashboard has no contact id). */
export function contactAvatarSeed({ phone, id, name }: AvatarContact): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  return digits || id || name || 'contact'
}

const cache = new Map<string, string>()

export function contactAvatarUri(seed: string): string {
  let uri = cache.get(seed)
  if (!uri) {
    uri = createAvatar(notionists, { seed, backgroundColor: BACKGROUNDS }).toDataUri()
    cache.set(seed, uri)
  }
  return uri
}
