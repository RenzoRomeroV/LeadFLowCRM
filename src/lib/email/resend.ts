/**
 * Minimal Resend REST client (RQ2026-1002 Fase C). Plain fetch, not the
 * `resend` npm SDK — matches this project's existing convention of
 * calling external APIs directly (see src/lib/social/meta-api.ts,
 * src/lib/google-calendar/google-api.ts) rather than adding a
 * provider SDK dependency per integration.
 */

const RESEND_API_URL = 'https://api.resend.com/emails'

export interface SendEmailArgs {
  to: string
  subject: string
  html: string
}

export interface SendEmailResult {
  id: string
}

export async function sendEmail(args: SendEmailArgs): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is not configured.')
  }
  const from = process.env.RESEND_FROM_EMAIL
  if (!from) {
    throw new Error('RESEND_FROM_EMAIL is not configured.')
  }

  const response = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [args.to],
      subject: args.subject,
      html: args.html,
    }),
  })
  if (!response.ok) {
    let message = `Resend API error: ${response.status}`
    try {
      const body = (await response.json()) as { message?: string }
      if (body.message) message = body.message
    } catch {
      // non-JSON body — keep the fallback
    }
    throw new Error(message)
  }
  const data = (await response.json()) as { id?: string }
  if (!data.id) {
    throw new Error('Resend response did not include a message id.')
  }
  return { id: data.id }
}
