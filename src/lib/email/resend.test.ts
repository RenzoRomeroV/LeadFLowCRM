import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { sendEmail } from './resend'

const ORIGINAL_ENV = { ...process.env }

describe('sendEmail', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    process.env.RESEND_API_KEY = 'test-key'
    process.env.RESEND_FROM_EMAIL = 'citas@example.com'
  })

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV }
  })

  it('posts to the Resend API with the Bearer key and the message fields', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ id: 'email-123' }), { status: 200 }))
    const result = await sendEmail({ to: 'client@example.com', subject: 'Hola', html: '<p>Hola</p>' })
    expect(result).toEqual({ id: 'email-123' })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toBe('https://api.resend.com/emails')
    expect((init as RequestInit & { headers: Record<string, string> }).headers.Authorization).toBe(
      'Bearer test-key',
    )
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body).toEqual({
      from: 'citas@example.com',
      to: ['client@example.com'],
      subject: 'Hola',
      html: '<p>Hola</p>',
    })
  })

  it('throws a clear error when RESEND_API_KEY is not configured', async () => {
    delete process.env.RESEND_API_KEY
    await expect(sendEmail({ to: 'a@b.com', subject: 's', html: 'h' })).rejects.toThrow(/RESEND_API_KEY/)
  })

  it('throws a clear error when RESEND_FROM_EMAIL is not configured', async () => {
    delete process.env.RESEND_FROM_EMAIL
    await expect(sendEmail({ to: 'a@b.com', subject: 's', html: 'h' })).rejects.toThrow(/RESEND_FROM_EMAIL/)
  })

  it('throws when Resend responds with a non-2xx status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ message: 'invalid from address' }), { status: 422 }),
    )
    await expect(
      sendEmail({ to: 'a@b.com', subject: 's', html: 'h' }),
    ).rejects.toThrow(/invalid from address/)
  })
})
