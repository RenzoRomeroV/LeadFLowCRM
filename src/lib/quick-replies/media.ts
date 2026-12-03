import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

export interface QuickReplyMediaContext {
  accountId: string
  /** NEXT_PUBLIC_SUPABASE_URL — the only host a quick-reply image may live on. */
  storageBase: string
}

export type QuickReplyMediaResult = { ok: true; media_url: string | null } | { ok: false; error: string }

/**
 * A quick-reply image must be a public chat-media object inside the
 * caller's own account folder — the URL is later handed to Meta and shown
 * to every member, so a foreign or arbitrary URL is refused.
 */
export function parseQuickReplyMedia(value: unknown, ctx: QuickReplyMediaContext): QuickReplyMediaResult {
  if (value == null || value === '') return { ok: true, media_url: null }
  if (typeof value !== 'string') return { ok: false, error: t('quickReplies.mediaInvalid') }
  let url: URL
  let base: URL
  try {
    url = new URL(value)
    base = new URL(ctx.storageBase)
  } catch {
    return { ok: false, error: t('quickReplies.mediaInvalid') }
  }
  const prefix = `/storage/v1/object/public/chat-media/account-${ctx.accountId}/`
  const ok =
    url.protocol === 'https:' &&
    url.host === base.host &&
    url.pathname.startsWith(prefix) &&
    !value.includes('..') &&
    url.pathname.length > prefix.length
  return ok ? { ok: true, media_url: value } : { ok: false, error: t('quickReplies.mediaInvalid') }
}
