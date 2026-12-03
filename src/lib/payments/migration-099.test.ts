import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guardas de texto sobre la migración 099 (cobros por el chat).
const sql = readFileSync(
  join(__dirname, '..', '..', '..', 'supabase', 'migrations', '099_payments.sql'),
  'utf8',
)

describe('migration 099 — payments', () => {
  it('creates the three tables off by default', () => {
    expect(sql).toMatch(/create table[^;]*payment_settings/i)
    expect(sql).toMatch(/create table[^;]*payment_methods/i)
    expect(sql).toMatch(/create table[^;]*\bpayments\b/i)
    expect(sql).toMatch(/enabled\s+boolean\s+not null\s+default false/i)
    expect(sql).toMatch(/bot_sends_methods\s+boolean\s+not null\s+default false/i)
    expect(sql).toMatch(/ai_reviews_vouchers\s+boolean\s+not null\s+default false/i)
  })

  it('pins the payment state machine values', () => {
    for (const s of ['awaiting_voucher', 'in_review', 'confirmed', 'not_received', 'cancelled', 'voided']) {
      expect(sql).toContain(`'${s}'`)
    }
  })

  it('prevents confirming the same operation number twice', () => {
    expect(sql).toMatch(
      /create unique index[^;]*payments_confirmed_operation_unique[^;]*where\s+status\s*=\s*'confirmed'/i,
    )
  })

  it('allows only one open payment per conversation', () => {
    expect(sql).toMatch(
      /create unique index[^;]*payments_one_open_per_conversation[^;]*\(conversation_id\)[^;]*where\s+status\s+in\s*\('awaiting_voucher',\s*'in_review'\)/i,
    )
  })

  it('has no browser write policy on payments', () => {
    expect(sql).not.toMatch(/on payments\s+for\s+(insert|update|delete|all)/i)
  })

  it('keeps updated_at fresh with the shared trigger on all three tables (idempotent)', () => {
    for (const table of ['payment_settings', 'payment_methods', 'payments']) {
      expect(sql).toMatch(new RegExp(`drop trigger if exists set_updated_at on ${table};`, 'i'))
      expect(sql).toMatch(
        new RegExp(
          String.raw`create trigger set_updated_at\s+before update on ${table}\s+for each row execute function update_updated_at_column\(\);`,
          'i',
        ),
      )
    }
  })

  it('allows the payment_review notification type', () => {
    expect(sql).toMatch(/check \(type in \([^)]*'payment_review'/i)
  })
})
