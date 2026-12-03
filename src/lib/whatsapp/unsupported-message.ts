/**
 * The webhook stores messages WhatsApp itself cannot represent (a poll, a
 * view-once photo, a location from an old build…) as
 * "[Unsupported message type: <type>]" or "[… — <reason from Meta>]"
 * (see `src/app/api/whatsapp/webhook/route.ts`). That raw English text is
 * kept in the database for debugging; the UI shows a friendly translated
 * label instead whenever this returns true.
 */
const UNSUPPORTED_RE = /^\[Unsupported message type: [^\]]*\]$/

export function isUnsupportedMessageText(text: string | null | undefined): boolean {
  return Boolean(text) && UNSUPPORTED_RE.test(text!.trim())
}
