/**
 * What a failed prospecting send means — so one bad situation never burns
 * the whole approved list:
 *  - account: the number, token, template or Meta account can't send right
 *    now → pause the account, put the prospect back to "approved";
 *  - retry: throughput limit / our DB hiccup → back to "approved", no pause;
 *  - not_on_whatsapp: that business has no WhatsApp → the advisor calls;
 *  - recipient: Meta refused that one person → fail only that prospect;
 *  - delivered: Meta accepted it, only our save failed → count it as sent;
 *  - unknown: fail the prospect; the sender pauses after 3 in a row.
 */
export type PauseReason = 'whatsapp_unavailable' | 'template_unavailable' | 'meta_restricted'

export type SendErrorKind =
  | { kind: 'account'; reason: PauseReason }
  | { kind: 'retry' }
  | { kind: 'not_on_whatsapp' }
  | { kind: 'recipient' }
  | { kind: 'delivered' }
  | { kind: 'unknown' }

export function classifySendError(err: unknown): SendErrorKind {
  const code = typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : ''
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : ''

  if (code === 'whatsapp_not_configured') return { kind: 'account', reason: 'whatsapp_unavailable' }
  if (code === 'template_malformed') return { kind: 'account', reason: 'template_unavailable' }
  if (code === 'db_error') return /sent to Meta/i.test(message) ? { kind: 'delivered' } : { kind: 'retry' }

  if (/\b131026\b|undeliverable/i.test(message)) return { kind: 'not_on_whatsapp' }
  if (/\b(131049|131050|131051|131052|131053|131021)\b/.test(message)) return { kind: 'recipient' }
  if (/\b(13200\d|13201\d|132068|132069)\b|\btemplate\b/i.test(message)) return { kind: 'account', reason: 'template_unavailable' }
  if (/access token|oauth|\(#(10|190|200)\)/i.test(message)) return { kind: 'account', reason: 'whatsapp_unavailable' }
  if (/\b(131031|131042|131048|368)\b/.test(message)) return { kind: 'account', reason: 'meta_restricted' }
  if (/\b(130429|131056|80007)\b|\(#4\)|rate limit/i.test(message)) return { kind: 'retry' }
  return { kind: 'unknown' }
}
