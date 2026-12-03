import { contactAvatarSeed, contactAvatarUri, type AvatarContact } from '@/lib/avatar/contact-avatar'
import { cn } from '@/lib/utils'

/**
 * Round contact avatar: the real photo when the contact has one, otherwise
 * the illustrated Notionists drawing for that contact (always the same one).
 * Size it with a class, e.g. `className="size-10"` (default size-10).
 */
export function ContactAvatar({
  contact,
  className,
}: {
  contact: AvatarContact & { avatarUrl?: string | null }
  className?: string
}) {
  const src = contact.avatarUrl || contactAvatarUri(contactAvatarSeed(contact))
  return (
    // eslint-disable-next-line @next/next/no-img-element -- inline data URI / external CDN photo
    <img
      src={src}
      alt=""
      aria-hidden
      className={cn('size-10 shrink-0 rounded-full border border-border bg-muted object-cover', className)}
    />
  )
}
