import type { VoucherCheck } from '@/types'

export type VoucherReadingInput = Omit<VoucherCheck, 'flags'> & { isVoucher: boolean }

export interface VoucherExpectations {
  holderNames: string[]
  expectedAmount: number | null
  tolerance: number
  now: Date
  knownOperationNumbers: string[]
}

/** Tokens del nombre sin acentos ni mayúsculas; los puntos se quitan ("S.A.C." -> "sac"). */
function nameTokens(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[.]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/** Cada token de `a` es igual o prefijo de un token distinto de `b` (sin importar el orden). */
function tokensContained(a: string[], b: string[]): boolean {
  if (a.length === 0) return false
  const free = b.slice()
  for (const t of a) {
    const i = free.findIndex((x) => x === t || x.startsWith(t))
    if (i < 0) return false
    free.splice(i, 1)
  }
  return true
}

function holderMatches(reading: string, configured: string): boolean {
  const a = nameTokens(reading)
  const b = nameTokens(configured)
  return tokensContained(a, b) || tokensContained(b, a)
}

const limaDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Lima',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function normalizeOp(s: string): string {
  return s.replace(/\s+/g, '').toLowerCase()
}

/** Parse an ISO date; naive date-times and date-only values are Lima time (-05:00). */
function parsePaidAt(raw: string): Date | null {
  let v = raw.trim()
  const hasZone = /(Z|[+-]\d{2}(:?\d{2})?)$/i.test(v.replace(/^\d{4}-\d{2}-\d{2}/, ''))
  if (!hasZone) {
    v = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00-05:00` : `${v.replace(' ', 'T')}-05:00`
  }
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Compare a voucher reading against what we expect; returns stable flag codes. */
export function evaluateVoucher(
  reading: VoucherReadingInput,
  expect: VoucherExpectations,
): VoucherCheck {
  const { isVoucher, ...data } = reading
  const flags: string[] = []

  if (!isVoucher) {
    return { ...data, flags: ['not_a_voucher'] }
  }

  if (data.amount === null || !Number.isFinite(data.amount)) {
    flags.push('amount_unreadable')
  } else if (
    expect.expectedAmount !== null &&
    Math.abs(data.amount - expect.expectedAmount) > expect.tolerance
  ) {
    flags.push('amount_mismatch')
  }

  const holders = expect.holderNames.filter((h) => nameTokens(h).length > 0)
  if (holders.length > 0 && !(data.holderName && holders.some((h) => holderMatches(data.holderName as string, h)))) {
    flags.push('holder_mismatch')
  }

  const paid = data.paidAt ? parsePaidAt(data.paidAt) : null
  if (!paid || Number.isNaN(paid.getTime())) {
    flags.push('date_unreadable')
  } else if (limaDay.format(paid) !== limaDay.format(expect.now)) {
    flags.push('date_not_today')
  }

  if (!data.operationNumber) {
    flags.push('operation_unreadable')
  } else {
    const op = normalizeOp(data.operationNumber)
    if (expect.knownOperationNumbers.some((k) => normalizeOp(k) === op)) {
      flags.push('operation_repeated')
    }
  }

  return { ...data, flags }
}
