import { validateInteractivePayload } from '@/lib/whatsapp/interactive'
import { getT } from '@/lib/i18n/translate'
import { parseQuickReplyMedia, type QuickReplyMediaContext } from './media'

const t = getT('Api')

export type QuickReplyKind = 'text' | 'interactive'

export interface StoredQuickReply {
  kind: QuickReplyKind
  content_text: string | null
  interactive_payload: unknown
  media_url?: string | null
}

export type QuickReplyPatchResult =
  | { ok: true; update: Record<string, unknown> }
  | { ok: false; error: string }

/**
 * `media` is required to accept a `media_url` in the body (the image must
 * belong to the caller's account); without it any image change is refused.
 */
export function resolveQuickReplyPatch(
  body: Record<string, unknown>,
  stored: StoredQuickReply,
  media?: QuickReplyMediaContext,
): QuickReplyPatchResult {
  const update: Record<string, unknown> = {}

  if (typeof body.title === 'string') {
    const title = body.title.trim()
    if (!title) return { ok: false, error: t('common.titleEmpty') }
    update.title = title
  }

  let kind = stored.kind
  if ('kind' in body) {
    if (body.kind !== 'text' && body.kind !== 'interactive') {
      return { ok: false, error: t('quickReplies.kindInvalid') }
    }
    kind = body.kind
    update.kind = kind
    if (kind === 'interactive') {
      update.interactive_payload = body.interactive_payload
      update.content_text = null
      update.media_url = null
    } else {
      update.content_text = body.content_text
      update.interactive_payload = null
    }
  } else {
    if ('content_text' in body) update.content_text = body.content_text ?? null
    if ('interactive_payload' in body) {
      update.interactive_payload = body.interactive_payload ?? null
    }
  }

  if (kind === 'text' && 'media_url' in body) {
    if (!media) return { ok: false, error: t('quickReplies.mediaInvalid') }
    const parsed = parseQuickReplyMedia(body.media_url, media)
    if (!parsed.ok) return parsed
    update.media_url = parsed.media_url
  }

  const merged = { ...stored, ...update }

  if (merged.content_text != null && typeof merged.content_text !== 'string') {
    return { ok: false, error: t('quickReplies.contentTextRequired') }
  }

  if (kind === 'interactive' || update.interactive_payload != null) {
    const result = validateInteractivePayload(merged.interactive_payload)
    if (!result.ok) return { ok: false, error: result.error }
  }

  if (kind === 'text') {
    const text = merged.content_text
    const hasText = typeof text === 'string' && !!text.trim()
    // An image alone is a valid quick reply; otherwise text is required.
    if (!hasText && !merged.media_url) {
      return { ok: false, error: t('quickReplies.contentTextRequired') }
    }
  }

  return { ok: true, update }
}
