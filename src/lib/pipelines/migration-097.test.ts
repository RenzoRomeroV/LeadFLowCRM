import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guardas de texto sobre la migración 097 (pipeline automático).
const sql = readFileSync(
  join(__dirname, '..', '..', '..', 'supabase', 'migrations', '097_pipeline_auto_move.sql'),
  'utf8',
)

describe('migration 097 — pipeline auto move', () => {
  it('adds the pipeline switches, stage criteria and the human lock, all off by default', () => {
    expect(sql).toMatch(/ai_auto_move\s+boolean\s+not null\s+default false/i)
    expect(sql).toMatch(/auto_create_from_whatsapp\s+boolean\s+not null\s+default false/i)
    expect(sql).toMatch(/appointment_stage_id\s+uuid/i)
    expect(sql).toMatch(/on delete set null/i)
    expect(sql).toMatch(/auto_move_criteria\s+text/i)
    expect(sql).toMatch(/ai_stage_locked\s+boolean\s+not null\s+default false/i)
  })

  it('allows only one auto-create pipeline per account', () => {
    expect(sql).toMatch(/create unique index[\s\S]*?where\s+auto_create_from_whatsapp/i)
  })

  it('creates deal_stage_events readable by members and not writable from the browser', () => {
    expect(sql).toMatch(/create table[^;]*deal_stage_events/i)
    expect(sql).toMatch(/enable row level security/i)
    expect(sql).toMatch(/for select[\s\S]*?is_account_member/i)
    expect(sql).not.toMatch(/on deal_stage_events for insert/i)
  })

  it('records and locks human moves in a trigger', () => {
    expect(sql).toMatch(/before update of stage_id on deals/i)
    expect(sql).toMatch(/auth\.uid\(\) is not null/i)
    expect(sql).toMatch(/ai_stage_locked := true/i)
  })

  it('defines the two atomic functions for the service role only', () => {
    expect(sql).toMatch(/create or replace function move_deal_stage/i)
    expect(sql).toMatch(/create or replace function create_inbound_deal/i)
    expect(sql).toMatch(/pg_advisory_xact_lock/i)
    expect(sql).toMatch(/'not_forward'/)
    expect(sql).toMatch(/'locked'/)
    expect(sql).toMatch(/'no_criteria'/)
    expect(sql).toMatch(/revoke execute/i)
    expect(sql).toMatch(/grant execute[\s\S]*?service_role/i)
  })

  it('allows the deal_stage_moved notification type', () => {
    expect(sql).toMatch(/'deal_stage_moved'/)
  })
})
