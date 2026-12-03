import { describe, it, expect, vi, afterEach } from 'vitest'
import { readVoucherImage, parseVoucherJson } from './vision'
import { resolveOpenAiCompatibleEndpoint } from './providers/openai-compatible'
import type { AiConfig } from './types'

vi.mock('./providers/openai-compatible', async (orig) => {
  const actual = await orig<typeof import('./providers/openai-compatible')>()
  return { ...actual, resolveOpenAiCompatibleEndpoint: vi.fn(actual.resolveOpenAiCompatibleEndpoint) }
})

const JSON_OUT =
  '{"is_voucher":true,"amount":150,"holder_name":"SOSAZ","paid_at":"2026-11-29T10:00:00-05:00","operation_number":"999","app":"yape"}'

const cfg = (p: Partial<AiConfig>): AiConfig =>
  ({ provider: 'openai', model: 'gpt-4o', baseUrl: null, apiKey: 'k', ...p }) as AiConfig

const okJson = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('readVoucherImage', () => {
  it('sends the image URL to OpenAI as image_url and parses the JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      okJson({ choices: [{ message: { content: JSON_OUT } }], usage: { total_tokens: 321 } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { reading, totalTokens } = await readVoucherImage(cfg({}), 'https://img/x.jpg')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
    const body = JSON.parse(init.body)
    expect(body.model).toBe('gpt-4o')
    expect(body.messages[0].content).toContainEqual({
      type: 'image_url',
      image_url: { url: 'https://img/x.jpg' },
    })
    expect(reading).toEqual({
      isVoucher: true,
      amount: 150,
      holderName: 'SOSAZ',
      paidAt: '2026-11-29T10:00:00-05:00',
      operationNumber: '999',
      app: 'yape',
    })
    expect(totalTokens).toBe(321)
  })

  it('uses the Anthropic image source shape', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      okJson({ content: [{ type: 'text', text: JSON_OUT }], usage: { input_tokens: 100, output_tokens: 20 } }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { totalTokens } = await readVoucherImage(
      cfg({ provider: 'anthropic', model: 'claude-x' }),
      'https://img/x.jpg',
    )
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.anthropic.com/v1/messages')
    expect(init.headers['x-api-key']).toBe('k')
    const body = JSON.parse(init.body)
    expect(body.messages[0].content).toContainEqual({
      type: 'image',
      source: { type: 'url', url: 'https://img/x.jpg' },
    })
    expect(totalTokens).toBe(120)
  })

  it('parses JSON wrapped in a code block', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        okJson({ choices: [{ message: { content: 'Aqui:\n```json\n' + JSON_OUT + '\n```' } }] }),
      ),
    )
    const { reading, totalTokens } = await readVoucherImage(cfg({}), 'https://img/x.jpg')
    expect(reading.amount).toBe(150)
    expect(totalTokens).toBeNull()
    expect(parseVoucherJson('no json')).toBeNull()
  })

  it('throws on HTTP error and on timeout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'boom' } }), { status: 500 })),
    )
    await expect(readVoucherImage(cfg({}), 'https://img/x.jpg')).rejects.toMatchObject({
      name: 'AiError',
      code: 'provider_error',
    })

    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_u: string, init: RequestInit) =>
          new Promise((_res, rej) => {
            init.signal!.addEventListener('abort', () => rej(init.signal!.reason))
          }),
      ),
    )
    const p = readVoucherImage(cfg({}), 'https://img/x.jpg', { timeoutMs: 5000 })
    const assertion = expect(p).rejects.toMatchObject({ name: 'AiError', code: 'timeout' })
    await vi.advanceTimersByTimeAsync(5000)
    await assertion
  })

  it('rejects a blocked openai_compatible URL with blocked_url', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(
      readVoucherImage(
        cfg({ provider: 'openai_compatible', baseUrl: 'https://127.0.0.1/v1' }),
        'https://img/x.jpg',
      ),
    ).rejects.toMatchObject({ name: 'AiError', code: 'blocked_url' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the openai_compatible request shape (max_tokens, no response_format, redirect manual)', async () => {
    vi.mocked(resolveOpenAiCompatibleEndpoint).mockResolvedValueOnce('https://llm.example/v1/chat/completions')
    const fetchMock = vi.fn().mockResolvedValue(okJson({ choices: [{ message: { content: JSON_OUT } }] }))
    vi.stubGlobal('fetch', fetchMock)
    await readVoucherImage(
      cfg({ provider: 'openai_compatible', baseUrl: 'https://llm.example/v1', model: 'm' }),
      'https://img/x.jpg',
    )
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://llm.example/v1/chat/completions')
    expect(init.redirect).toBe('manual')
    const body = JSON.parse(init.body)
    expect(body.max_tokens).toBe(400)
    expect(body).not.toHaveProperty('max_completion_tokens')
    expect(body).not.toHaveProperty('response_format')
    expect(body.messages[0].content).toContainEqual({ type: 'image_url', image_url: { url: 'https://img/x.jpg' } })
  })

  it('uses 1000 completion tokens for OpenAI', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson({ choices: [{ message: { content: JSON_OUT } }] }))
    vi.stubGlobal('fetch', fetchMock)
    await readVoucherImage(cfg({}), 'https://img/x.jpg')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).max_completion_tokens).toBe(1000)
  })
})

describe('parseVoucherJson amount', () => {
  const amt = (a: unknown) =>
    parseVoucherJson(JSON.stringify({ is_voucher: true, amount: a }))?.amount
  it('parses decimal comma, thousands separators and garbage', () => {
    expect(amt('150,50')).toBe(150.5)
    expect(amt('1,500.00')).toBe(1500)
    expect(amt('1.500,00')).toBe(1500)
    expect(amt('1,500')).toBe(1500)
    expect(amt('S/ 150')).toBe(150)
    expect(amt('1.500')).toBe(1500)
    expect(amt('12.500.000')).toBe(12500000)
    expect(amt('150.50')).toBe(150.5)
    expect(amt('')).toBeNull()
    expect(amt('abc')).toBeNull()
    expect(amt(null)).toBeNull()
  })
})
