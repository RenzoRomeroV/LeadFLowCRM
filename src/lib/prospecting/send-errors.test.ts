import { describe, expect, it } from 'vitest'
import { SendMessageError } from '@/lib/whatsapp/send-message'
import { classifySendError } from './send-errors'

const meta = (text: string) => new SendMessageError('meta_error', `Meta API error: ${text}`, 502)

describe('classifySendError', () => {
  // Final review: "WhatsApp not configured" matched /not.*whatsapp/ and sent
  // every approved prospect to the call list.
  it('a missing WhatsApp setup is an account problem, not the business lacking WhatsApp', () => {
    const err = new SendMessageError('whatsapp_not_configured', 'WhatsApp not configured. Please set up your WhatsApp integration first.', 400)
    expect(classifySendError(err)).toEqual({ kind: 'account', reason: 'whatsapp_unavailable' })
  })

  it('only Meta’s "undeliverable" means the number has no WhatsApp', () => {
    expect(classifySendError(meta('(#131026) Message Undeliverable.'))).toEqual({ kind: 'not_on_whatsapp' })
  })

  // Account-wide: pausing beats burning the approved list one by one.
  it('template, token and account restrictions pause the account', () => {
    expect(classifySendError(meta('(#132001) Template name does not exist in the translation'))).toEqual({
      kind: 'account',
      reason: 'template_unavailable',
    })
    expect(classifySendError(meta('(#132015) Template is paused'))).toEqual({ kind: 'account', reason: 'template_unavailable' })
    expect(classifySendError(new SendMessageError('template_malformed', 'Template row is malformed locally', 500))).toEqual({
      kind: 'account',
      reason: 'template_unavailable',
    })
    expect(classifySendError(meta('Error validating access token: Session has expired'))).toEqual({
      kind: 'account',
      reason: 'whatsapp_unavailable',
    })
    expect(classifySendError(meta('(#190) Invalid OAuth access token'))).toEqual({ kind: 'account', reason: 'whatsapp_unavailable' })
    expect(classifySendError(meta('(#131031) Business Account locked'))).toEqual({ kind: 'account', reason: 'meta_restricted' })
    expect(classifySendError(meta('(#131048) Spam rate limit hit'))).toEqual({ kind: 'account', reason: 'meta_restricted' })
  })

  it('throughput limits and our own DB hiccups are retried later', () => {
    expect(classifySendError(meta('(#130429) Rate limit hit'))).toEqual({ kind: 'retry' })
    expect(classifySendError(meta('(#131056) Pair rate limit hit'))).toEqual({ kind: 'retry' })
    expect(classifySendError(new SendMessageError('db_error', 'Failed to create contact', 500))).toEqual({ kind: 'retry' })
  })

  it('a message Meta accepted but we failed to save still counts as sent', () => {
    expect(classifySendError(new SendMessageError('db_error', 'Message sent to Meta but failed to save to DB: boom', 500))).toEqual({
      kind: 'delivered',
    })
  })

  it('recipient-only refusals fail just that prospect', () => {
    expect(classifySendError(meta('(#131049) This message was not delivered to maintain healthy ecosystem engagement'))).toEqual({
      kind: 'recipient',
    })
    expect(classifySendError(meta('(#131050) User has stopped receiving marketing messages'))).toEqual({ kind: 'recipient' })
  })

  it('anything else is unknown', () => {
    expect(classifySendError(new Error('socket hang up'))).toEqual({ kind: 'unknown' })
    expect(classifySendError('weird')).toEqual({ kind: 'unknown' })
  })
})
