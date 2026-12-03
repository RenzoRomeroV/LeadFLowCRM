import { AiError, type AiConfig } from './types'
import { providerHttpError, toNetworkError } from './providers/shared'
import { resolveOpenAiCompatibleEndpoint } from './providers/openai-compatible'
import type { VoucherCheck } from '@/types'

const DEFAULT_TIMEOUT_MS = 20_000
const MAX_TOKENS = 400
// Reasoning models spend completion tokens on thinking; leave room for the JSON.
const OPENAI_MAX_COMPLETION_TOKENS = 1000

export type VoucherReading = Omit<VoucherCheck, 'flags'> & { isVoucher: boolean }

const VOUCHER_PROMPT =
  'Analiza esta imagen. Determina si es un comprobante de pago de Yape o Plin (captura de la app). ' +
  'Responde SOLO con un JSON, sin texto adicional, con esta forma exacta: ' +
  '{"is_voucher":boolean,"amount":number|null,"holder_name":string|null,"paid_at":"ISO 8601 con zona horaria, ej. 2026-11-29T14:30:00-05:00"|null,"operation_number":string|null,"app":"yape"|"plin"|null}. ' +
  'amount es el monto pagado en soles (número). holder_name es el nombre del destinatario que recibió el pago. ' +
  'paid_at es la fecha y hora del pago en formato ISO 8601 con desfase horario (hora de Perú, -05:00). Si un dato no se lee con claridad, usa null.'

function parseAmountString(raw: string): number | null {
  let t = raw.replace(/[^\d.,]/g, '')
  if (!/\d/.test(t)) return null
  if (t.includes(',') && t.includes('.')) {
    // The last separator is the decimal one.
    if (t.lastIndexOf(',') > t.lastIndexOf('.')) t = t.replace(/\./g, '').replace(',', '.')
    else t = t.replace(/,/g, '')
  } else if (t.includes(',')) {
    t = /^\d+,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    // Solo puntos con grupos de 3 dígitos: separador de miles ("1.500" = 1500).
    t = t.replace(/\./g, '')
  }
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/** Parse the model's JSON answer; tolerates code fences / surrounding text. */
export function parseVoucherJson(raw: string): VoucherReading | null {
  if (typeof raw !== 'string') return null
  let text = raw.trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1].trim()
  let obj: unknown
  try {
    obj = JSON.parse(text)
  } catch {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    try {
      obj = JSON.parse(text.slice(start, end + 1))
    } catch {
      return null
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null
  const o = obj as Record<string, unknown>
  const str = (v: unknown): string | null =>
    typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null
  let amount: number | null = null
  if (typeof o.amount === 'number' && Number.isFinite(o.amount)) amount = o.amount
  else if (typeof o.amount === 'string') amount = parseAmountString(o.amount)
  const app = typeof o.app === 'string' ? o.app.trim().toLowerCase() : null
  return {
    isVoucher: o.is_voucher === true,
    amount,
    holderName: str(o.holder_name),
    paidAt: str(o.paid_at),
    operationNumber: str(o.operation_number),
    app: app === 'yape' || app === 'plin' ? app : null,
  }
}

function tokens(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null
}

interface VisionResponse {
  content?: { type?: string; text?: string }[]
  choices?: { message?: { content?: string } }[]
  usage?: {
    input_tokens?: number
    output_tokens?: number
    total_tokens?: number
  }
}

/** One vision call that reads a payment voucher image from a public URL. */
export async function readVoucherImage(
  config: AiConfig,
  imageUrl: string,
  opts: { timeoutMs?: number } = {},
): Promise<{ reading: VoucherReading; totalTokens: number | null }> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const anthropic = config.provider === 'anthropic'
  const compat = config.provider === 'openai_compatible'

  let url: string
  let headers: Record<string, string>
  let body: unknown
  let providerName: string
  if (anthropic) {
    providerName = 'Anthropic'
    url = 'https://api.anthropic.com/v1/messages'
    headers = {
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    }
    body = {
      model: config.model,
      max_tokens: MAX_TOKENS,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'url', url: imageUrl } },
            { type: 'text', text: VOUCHER_PROMPT },
          ],
        },
      ],
    }
  } else {
    providerName = compat ? 'OpenAI-compatible provider' : 'OpenAI'
    url = compat
      ? await resolveOpenAiCompatibleEndpoint(config.baseUrl)
      : 'https://api.openai.com/v1/chat/completions'
    headers = {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
    }
    body = {
      model: config.model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: VOUCHER_PROMPT },
            { type: 'image_url', image_url: { url: imageUrl } },
          ],
        },
      ],
      ...(compat ? { max_tokens: MAX_TOKENS } : { max_completion_tokens: OPENAI_MAX_COMPLETION_TOKENS }),
      ...(compat ? {} : { response_format: { type: 'json_object' } }),
    }
  }

  // AbortController (not AbortSignal.timeout) so the timeout works with fake timers.
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(new DOMException('timeout', 'TimeoutError')),
    timeoutMs,
  )
  try {
    let res: Response
    try {
      res = await fetch(url, {
        method: 'POST',
        ...(compat ? { redirect: 'manual' as const } : {}),
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      })
    } catch (err) {
      throw toNetworkError(err)
    }
    if (!res.ok) throw await providerHttpError(providerName, res)

    const data = (await res.json().catch(() => null)) as VisionResponse | null

    let text: string | undefined
    let totalTokens: number | null
    if (anthropic) {
      text = data?.content?.find((b) => b.type === 'text')?.text
      totalTokens = data?.usage
        ? (tokens(data.usage.input_tokens) ?? 0) + (tokens(data.usage.output_tokens) ?? 0)
        : null
    } else {
      text = data?.choices?.[0]?.message?.content
      totalTokens = tokens(data?.usage?.total_tokens)
    }

    const reading = typeof text === 'string' ? parseVoucherJson(text) : null
    if (!reading) {
      throw new AiError(`${providerName} did not return valid voucher JSON`, {
        code: 'invalid_response',
      })
    }
    return { reading, totalTokens }
  } finally {
    clearTimeout(timer)
  }
}
