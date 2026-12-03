const KNOWN_FLAGS = new Set([
  'not_a_voucher',
  'amount_mismatch',
  'amount_unreadable',
  'holder_mismatch',
  'date_not_today',
  'date_unreadable',
  'operation_unreadable',
  'operation_repeated',
])

/** Maps an evaluateVoucher flag code to its `Payments.flags.*` message key. */
export function flagLabelKey(flag: string): string {
  return KNOWN_FLAGS.has(flag) ? `Payments.flags.${flag}` : 'Payments.flags.unknown'
}
