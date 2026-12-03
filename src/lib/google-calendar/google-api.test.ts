import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  buildAuthorizationUrl,
  exchangeCode,
  getUserEmail,
  createEvent,
  deleteEvent,
  queryFreeBusy,
} from './google-api'

describe('buildAuthorizationUrl', () => {
  it('includes client_id, redirect_uri, state, and the calendar + email scopes', () => {
    const url = buildAuthorizationUrl('CLIENT123', 'https://x.test/callback', 'nonce-abc')
    expect(url).toContain('client_id=CLIENT123')
    expect(url).toContain('redirect_uri=https%3A%2F%2Fx.test%2Fcallback')
    expect(url).toContain('state=nonce-abc')
    expect(url).toContain('calendar.events')
    expect(url).toContain('calendar.freebusy')
    expect(url).toContain('userinfo.email')
  })

  it('forces a refresh_token with access_type=offline and prompt=consent', () => {
    const url = buildAuthorizationUrl('CLIENT123', 'https://x.test/callback', 'nonce-abc')
    expect(url).toContain('access_type=offline')
    expect(url).toContain('prompt=consent')
  })

  it('points at the Google accounts OAuth host', () => {
    const url = buildAuthorizationUrl('CLIENT123', 'https://x.test/callback', 'nonce-abc')
    expect(url.startsWith('https://accounts.google.com/o/oauth2/v2/auth')).toBe(true)
  })
})

describe('exchangeCode', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('returns the access token, refresh token and email scope token from a successful exchange', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ access_token: 'access-123', refresh_token: 'refresh-456', expires_in: 3600 }),
        { status: 200 },
      ),
    )
    const result = await exchangeCode({
      clientId: 'CLIENT123',
      clientSecret: 'SECRET',
      redirectUri: 'https://x.test/callback',
      code: 'c0de',
    })
    expect(result).toEqual({ accessToken: 'access-123', refreshToken: 'refresh-456' })
  })

  it('throws when Google responds with a non-2xx status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }),
    )
    await expect(
      exchangeCode({ clientId: 'C', clientSecret: 'S', redirectUri: 'https://x.test/callback', code: 'bad' }),
    ).rejects.toThrow()
  })

  it('throws a clear error when Google omits the refresh token (e.g. consent was not actually re-prompted)', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'access-123', expires_in: 3600 }), { status: 200 }),
    )
    await expect(
      exchangeCode({ clientId: 'C', clientSecret: 'S', redirectUri: 'https://x.test/callback', code: 'c0de' }),
    ).rejects.toThrow()
  })
})

describe('getUserEmail', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('returns the email from the userinfo endpoint', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ email: 'owner@acme.test' }), { status: 200 }))
    const email = await getUserEmail('access-123')
    expect(email).toBe('owner@acme.test')
    const [, init] = fetchSpy.mock.calls[0]!
    expect((init as RequestInit & { headers: Record<string, string> }).headers.Authorization).toBe(
      'Bearer access-123',
    )
  })

  it('throws when Google responds with a non-2xx status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 401 }))
    await expect(getUserEmail('bad-token')).rejects.toThrow()
  })
})

describe('createEvent', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('creates an event with conferenceData and extracts the Meet link', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'event-123',
          conferenceData: {
            entryPoints: [
              { entryPointType: 'phone', uri: 'tel:+1-555' },
              { entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' },
            ],
          },
        }),
        { status: 200 },
      ),
    )
    const result = await createEvent({
      accessToken: 'access-1',
      calendarId: 'primary',
      summary: 'Cita: Juana Pérez',
      description: 'Consulta inicial',
      startIso: '2026-06-20T15:00:00.000Z',
      endIso: '2026-06-20T15:30:00.000Z',
      timezone: 'America/Lima',
      attendeeEmail: 'juana@example.com',
    })
    expect(result).toEqual({ eventId: 'event-123', meetLink: 'https://meet.google.com/abc-defg-hij' })

    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/calendars/primary/events')
    expect(String(url)).toContain('conferenceDataVersion=1')
    expect(String(url)).toContain('sendUpdates=all')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body.attendees).toEqual([{ email: 'juana@example.com' }])
    expect(body.conferenceData.createRequest.conferenceSolutionKey).toEqual({ type: 'hangoutsMeet' })
    expect(body.start).toEqual({ dateTime: '2026-06-20T15:00:00.000Z', timeZone: 'America/Lima' })
  })

  it('returns a null meetLink when the event has no video entry point', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'event-123' }), { status: 200 }),
    )
    const result = await createEvent({
      accessToken: 'access-1',
      calendarId: 'primary',
      summary: 'x',
      startIso: '2026-06-20T15:00:00.000Z',
      endIso: '2026-06-20T15:30:00.000Z',
      timezone: 'America/Lima',
      attendeeEmail: 'juana@example.com',
    })
    expect(result).toEqual({ eventId: 'event-123', meetLink: null })
  })

  it('throws when Google responds with a non-2xx status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Invalid attendee email' } }), { status: 400 }),
    )
    await expect(
      createEvent({
        accessToken: 'access-1',
        calendarId: 'primary',
        summary: 'x',
        startIso: '2026-06-20T15:00:00.000Z',
        endIso: '2026-06-20T15:30:00.000Z',
        timezone: 'America/Lima',
        attendeeEmail: 'bad',
      }),
    ).rejects.toThrow(/Invalid attendee email/)
  })
})

describe('deleteEvent', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('deletes the event', async () => {
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }))
    await deleteEvent({ accessToken: 'access-1', calendarId: 'primary', eventId: 'event-123' })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/calendars/primary/events/event-123')
    expect((init as RequestInit).method).toBe('DELETE')
  })

  it('treats "already gone" (404/410) as success instead of throwing', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 410 }))
    await expect(
      deleteEvent({ accessToken: 'access-1', calendarId: 'primary', eventId: 'event-123' }),
    ).resolves.toBeUndefined()
  })

  it('throws on a real error', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }))
    await expect(
      deleteEvent({ accessToken: 'access-1', calendarId: 'primary', eventId: 'event-123' }),
    ).rejects.toThrow()
  })
})

describe('queryFreeBusy', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('returns the busy intervals for the requested calendar', async () => {
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          calendars: {
            primary: {
              busy: [{ start: '2026-06-20T15:00:00Z', end: '2026-06-20T15:30:00Z' }],
            },
          },
        }),
        { status: 200 },
      ),
    )
    const result = await queryFreeBusy({
      accessToken: 'access-1',
      calendarId: 'primary',
      timeMinIso: '2026-06-20T00:00:00.000Z',
      timeMaxIso: '2026-06-27T00:00:00.000Z',
    })
    expect(result).toEqual([{ start: '2026-06-20T15:00:00Z', end: '2026-06-20T15:30:00Z' }])
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(String(url)).toContain('/freeBusy')
    const body = JSON.parse((init as RequestInit).body as string)
    expect(body).toEqual({
      timeMin: '2026-06-20T00:00:00.000Z',
      timeMax: '2026-06-27T00:00:00.000Z',
      items: [{ id: 'primary' }],
    })
  })

  it('returns an empty array when the calendar has no busy intervals', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ calendars: { primary: {} } }), { status: 200 }),
    )
    const result = await queryFreeBusy({
      accessToken: 'access-1',
      calendarId: 'primary',
      timeMinIso: '2026-06-20T00:00:00.000Z',
      timeMaxIso: '2026-06-27T00:00:00.000Z',
    })
    expect(result).toEqual([])
  })

  it('throws on a non-2xx status', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }))
    await expect(
      queryFreeBusy({
        accessToken: 'access-1',
        calendarId: 'primary',
        timeMinIso: '2026-06-20T00:00:00.000Z',
        timeMaxIso: '2026-06-27T00:00:00.000Z',
      }),
    ).rejects.toThrow()
  })
})
