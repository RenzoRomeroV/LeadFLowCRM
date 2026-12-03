import { generateKeyPairSync, createVerify } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import {
  Ga4Error,
  buildJwtAssertion,
  createGa4Client,
  isGa4Configured,
  parseServiceAccount,
} from './client'

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

const SA = {
  type: 'service_account',
  client_email: 'reader@example.iam.gserviceaccount.com',
  private_key: privateKey,
  token_uri: 'https://oauth2.googleapis.com/token',
}

const ENV = { GA4_PROPERTY_ID: '123456', GA4_SERVICE_ACCOUNT_JSON: JSON.stringify(SA) }

function b64urlDecode(part: string) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
}

type Call = { url: string; init?: RequestInit }

function fakeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    return handler(url, init)
  }) as typeof fetch
  return { fn, calls }
}

function tokenResponse(token = 'tok-1', expiresIn = 3600) {
  return Response.json({ access_token: token, expires_in: expiresIn, token_type: 'Bearer' })
}

describe('isGa4Configured', () => {
  it('is false when either variable is missing or the key is not valid JSON', () => {
    expect(isGa4Configured({})).toBe(false)
    expect(isGa4Configured({ GA4_PROPERTY_ID: '1' })).toBe(false)
    expect(isGa4Configured({ GA4_SERVICE_ACCOUNT_JSON: JSON.stringify(SA) })).toBe(false)
    expect(isGa4Configured({ GA4_PROPERTY_ID: '1', GA4_SERVICE_ACCOUNT_JSON: '{nope' })).toBe(false)
    expect(isGa4Configured({ GA4_PROPERTY_ID: '1', GA4_SERVICE_ACCOUNT_JSON: '{"client_email":"x"}' })).toBe(false)
  })

  it('is true with a property id and a parseable service-account key', () => {
    expect(isGa4Configured(ENV)).toBe(true)
  })
})

describe('parseServiceAccount', () => {
  it('restores escaped newlines in the private key (one-line env value)', () => {
    const oneLine = JSON.stringify({ ...SA, private_key: privateKey.replace(/\n/g, '\\n') })
    const sa = parseServiceAccount(oneLine)
    expect(sa?.private_key).toBe(privateKey)
  })
})

describe('buildJwtAssertion', () => {
  it('builds an RS256-signed assertion for the analytics.readonly scope, valid for one hour', () => {
    const jwt = buildJwtAssertion(SA, 1_700_000_000)
    const [h, p, s] = jwt.split('.')
    expect(b64urlDecode(h)).toEqual({ alg: 'RS256', typ: 'JWT' })
    expect(b64urlDecode(p)).toEqual({
      iss: SA.client_email,
      scope: 'https://www.googleapis.com/auth/analytics.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    })
    const verifier = createVerify('RSA-SHA256')
    verifier.update(`${h}.${p}`)
    expect(verifier.verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true)
  })
})

describe('createGa4Client', () => {
  it('posts runReport to the property endpoint with a bearer token', async () => {
    const { fn, calls } = fakeFetch((url) =>
      url.includes('oauth2') ? tokenResponse() : Response.json({ rows: [] }),
    )
    const client = createGa4Client({ env: ENV, fetch: fn, now: () => 1_700_000_000_000 })
    const res = await client.runReport({ metrics: [{ name: 'activeUsers' }] })
    expect(res).toEqual({ rows: [] })
    const tokenCall = calls[0]
    expect(tokenCall.url).toBe('https://oauth2.googleapis.com/token')
    expect(String(tokenCall.init?.body)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer')
    const reportCall = calls[1]
    expect(reportCall.url).toBe('https://analyticsdata.googleapis.com/v1beta/properties/123456:runReport')
    expect(new Headers(reportCall.init?.headers).get('authorization')).toBe('Bearer tok-1')
    expect(JSON.parse(String(reportCall.init?.body))).toEqual({ metrics: [{ name: 'activeUsers' }] })
  })

  it('posts realtime and batch reports to their endpoints', async () => {
    const { fn, calls } = fakeFetch((url) =>
      url.includes('oauth2') ? tokenResponse() : Response.json({ reports: [] }),
    )
    const client = createGa4Client({ env: ENV, fetch: fn, now: () => 0 })
    await client.runRealtimeReport({ metrics: [{ name: 'activeUsers' }] })
    await client.batchRunReports([{ metrics: [{ name: 'sessions' }] }])
    expect(calls.map((c) => c.url)).toEqual([
      'https://oauth2.googleapis.com/token',
      'https://analyticsdata.googleapis.com/v1beta/properties/123456:runRealtimeReport',
      'https://analyticsdata.googleapis.com/v1beta/properties/123456:batchRunReports',
    ])
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({ requests: [{ metrics: [{ name: 'sessions' }] }] })
  })

  it('caches the token until five minutes before it expires', async () => {
    let now = 1_700_000_000_000
    let issued = 0
    const { fn, calls } = fakeFetch((url) =>
      url.includes('oauth2') ? tokenResponse(`tok-${++issued}`, 3600) : Response.json({}),
    )
    const client = createGa4Client({ env: ENV, fetch: fn, now: () => now })
    await client.runReport({})
    await client.runReport({})
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1)

    now += 54 * 60_000 // 54 min: still > 5 min of life left
    await client.runReport({})
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1)

    now += 2 * 60_000 // 56 min: inside the 5-minute refresh window
    await client.runReport({})
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(2)
    expect(new Headers(calls.at(-1)?.init?.headers).get('authorization')).toBe('Bearer tok-2')
  })

  it('shares one in-flight token request between concurrent reports', async () => {
    const { fn, calls } = fakeFetch((url) =>
      url.includes('oauth2') ? tokenResponse() : Response.json({}),
    )
    const client = createGa4Client({ env: ENV, fetch: fn, now: () => 0 })
    await Promise.all([client.runReport({}), client.runReport({}), client.runRealtimeReport({})])
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1)
  })

  it('throws not_configured without env vars, before any network call', async () => {
    const { fn, calls } = fakeFetch(() => Response.json({}))
    const client = createGa4Client({ env: {}, fetch: fn })
    await expect(client.runReport({})).rejects.toMatchObject({ name: 'Ga4Error', code: 'not_configured' })
    expect(calls).toHaveLength(0)
  })

  it.each([
    [400, 'bad_request'],
    [401, 'auth'],
    [403, 'auth'],
    [429, 'quota'],
    [500, 'http'],
  ] as const)('maps HTTP %i from the Data API to %s', async (status, code) => {
    const { fn } = fakeFetch((url) =>
      url.includes('oauth2')
        ? tokenResponse()
        : Response.json({ error: { message: 'boom', status: 'X' } }, { status }),
    )
    const client = createGa4Client({ env: ENV, fetch: fn, now: () => 0 })
    const err = await client.runReport({}).catch((e) => e)
    expect(err).toBeInstanceOf(Ga4Error)
    expect(err.code).toBe(code)
    expect(err.status).toBe(status)
  })

  it('maps a failed token exchange to auth and never puts the key in the message', async () => {
    const { fn } = fakeFetch(() => Response.json({ error: 'invalid_grant' }, { status: 400 }))
    const client = createGa4Client({ env: ENV, fetch: fn, now: () => 0 })
    const err = await client.runReport({}).catch((e) => e)
    expect(err).toMatchObject({ code: 'auth' })
    expect(String(err.message)).not.toContain('PRIVATE KEY')
  })

  it('maps an aborted/timed-out request to timeout and a network failure to network', async () => {
    const timeoutClient = createGa4Client({
      env: ENV,
      now: () => 0,
      fetch: fakeFetch((url) => {
        if (url.includes('oauth2')) return tokenResponse()
        throw new DOMException('The operation timed out.', 'TimeoutError')
      }).fn,
    })
    await expect(timeoutClient.runReport({})).rejects.toMatchObject({ code: 'timeout' })

    const netClient = createGa4Client({
      env: ENV,
      now: () => 0,
      fetch: fakeFetch((url) => {
        if (url.includes('oauth2')) return tokenResponse()
        throw new TypeError('fetch failed')
      }).fn,
    })
    await expect(netClient.runReport({})).rejects.toMatchObject({ code: 'network' })
  })

  it('passes an abort signal so slow calls are cut off', async () => {
    const { fn, calls } = fakeFetch((url) => (url.includes('oauth2') ? tokenResponse() : Response.json({})))
    const client = createGa4Client({ env: ENV, fetch: fn, now: () => 0, timeoutMs: 5000 })
    await client.runReport({})
    expect(calls.every((c) => c.init?.signal instanceof AbortSignal)).toBe(true)
  })
})
