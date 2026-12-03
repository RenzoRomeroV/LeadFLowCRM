import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guardas de texto sobre la migración 100 (precios consistentes, fase 2).
const sql = readFileSync(
  join(__dirname, '..', '..', '..', 'supabase', 'migrations', '100_prices.sql'),
  'utf8',
)

describe('migration 100 — prices', () => {
  it('creates the three tables, off by default', () => {
    expect(sql).toMatch(/create table if not exists ai_price_settings/i)
    expect(sql).toMatch(/create table if not exists price_conflicts/i)
    expect(sql).toMatch(/create table if not exists price_questions/i)
    expect(sql).toMatch(/use_products\s+boolean\s+not null\s+default false/i)
    expect(sql).toMatch(/verify_prices\s+boolean\s+not null\s+default true/i)
    expect(sql).toMatch(/conflict_action\s+text\s+not null\s+default 'ask_approver'/i)
  })

  it('adds last_scan_at to ai_price_settings idempotently', () => {
    expect(sql).toMatch(/alter table ai_price_settings add column if not exists last_scan_at timestamptz/i)
  })

  it('bounds the approver timeout and the conflict action', () => {
    expect(sql).toMatch(
      /approver_timeout_minutes\s+integer\s+not null\s+default 10\s+check \(approver_timeout_minutes between 1 and 240\)/i,
    )
    expect(sql).toMatch(/conflict_action in \('ask_approver',\s*'handoff'\)/i)
  })

  it('allows one open conflict per product name and one pending question per conversation', () => {
    expect(sql).toMatch(
      /create unique index if not exists[^;]*on price_conflicts\s*\(account_id,\s*lower\(product_name\)\)\s*where status = 'open'/i,
    )
    expect(sql).toMatch(
      /create unique index if not exists[^;]*on price_questions\s*\(conversation_id\)\s*where status = 'pending'/i,
    )
  })

  it('has no browser write policy on price_conflicts / price_questions', () => {
    expect(sql).not.toMatch(/on price_conflicts\s+for\s+(insert|update|delete|all)/i)
    expect(sql).not.toMatch(/on price_questions\s+for\s+(insert|update|delete|all)/i)
    expect(sql).toMatch(/on price_conflicts\s+for select/i)
    expect(sql).toMatch(/on price_questions\s+for select/i)
  })

  it('lets only admins write ai_price_settings', () => {
    expect(sql).toMatch(
      /on ai_price_settings\s+for insert with check \(is_account_member\(account_id, 'admin'\)\)/i,
    )
  })

  it('keeps updated_at fresh on all three tables (idempotent)', () => {
    for (const table of ['ai_price_settings', 'price_conflicts', 'price_questions']) {
      expect(sql).toMatch(new RegExp(`drop trigger if exists set_updated_at on ${table};`, 'i'))
      expect(sql).toMatch(
        new RegExp(
          String.raw`create trigger set_updated_at\s+before update on ${table}\s+for each row execute function update_updated_at_column\(\);`,
          'i',
        ),
      )
    }
  })

  it('allows every notification type including price_question', () => {
    expect(sql).toMatch(
      /check \(type in \('conversation_assigned',\s*'deal_stage_moved',\s*'payment_review',\s*'price_question'\)\)/i,
    )
  })

  it('guards ai_price_settings in redeem_invitation', () => {
    expect(sql).toMatch(/from ai_price_settings where account_id = v_old_account_id/i)
  })
})
