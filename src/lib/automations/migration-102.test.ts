import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  join(__dirname, '..', '..', '..', 'supabase', 'migrations', '102_automation_no_reply_timeout.sql'),
  'utf8',
)

describe('migration 102 — automation no_reply_timeout', () => {
  it('creates the dedupe table idempotently with cascading FKs', () => {
    expect(sql).toMatch(/create table if not exists automation_timeout_runs/i)
    expect(sql).toMatch(/automation_id uuid not null references automations\(id\) on delete cascade/i)
    expect(sql).toMatch(/conversation_id uuid not null references conversations\(id\) on delete cascade/i)
    expect(sql).toMatch(/anchor_at timestamptz not null/i)
    expect(sql).toMatch(/created_at timestamptz not null default now\(\)/i)
  })

  it('has a unique (automation_id, conversation_id, anchor_at)', () => {
    expect(sql).toMatch(/unique \(automation_id, conversation_id, anchor_at\)/i)
  })

  it('enables RLS with no browser policy (service role only)', () => {
    expect(sql).toMatch(/alter table automation_timeout_runs enable row level security/i)
    expect(sql).not.toMatch(/create policy/i)
  })

  it('does not touch a trigger_type CHECK (none exists on automations)', () => {
    expect(sql).not.toMatch(/add constraint[^;]*trigger_type/i)
  })
})
