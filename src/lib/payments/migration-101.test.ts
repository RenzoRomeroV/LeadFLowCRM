import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guardas de texto sobre la migración 101 (seguimiento de cobros).
const sql = readFileSync(
  join(__dirname, '..', '..', '..', 'supabase', 'migrations', '101_payments_followup.sql'),
  'utf8',
)

describe('migration 101 — payments followup', () => {
  it('adds the settings columns, all off by default', () => {
    expect(sql).toMatch(/add column if not exists followup_enabled boolean not null default false/i)
    expect(sql).toMatch(/add column if not exists approver_whatsapp_enabled boolean not null default false/i)
    expect(sql).toMatch(/add column if not exists followup_reminder_minutes integer not null default 120/i)
    expect(sql).toMatch(/add column if not exists followup_message text/i)
    expect(sql).toMatch(/add column if not exists followup_template_name text/i)
    expect(sql).toMatch(/add column if not exists approver_template_name text/i)
    expect(sql).toMatch(/add column if not exists approver_phones jsonb not null default '\{\}'/i)
  })

  it('bounds the reminder minutes between 15 and 1380', () => {
    expect(sql).toMatch(/followup_reminder_minutes between 15 and 1380/i)
  })

  it('adds the sent markers to payments', () => {
    expect(sql).toMatch(/alter table payments[\s\S]*add column if not exists reminder_sent_at timestamptz/i)
    expect(sql).toMatch(/add column if not exists followup_sent_at timestamptz/i)
  })

  it('is idempotent (no bare add column)', () => {
    expect(sql).not.toMatch(/add column (?!if not exists)/i)
  })

  it('replaces the message-times trigger function to reset the reply counter after 24h of silence', () => {
    const fn = sql.match(
      /create or replace function public\.track_conversation_message_times\(\)[\s\S]*?\$\$;/i,
    )
    expect(fn).not.toBeNull()
    const body = fn![0]
    expect(body).toMatch(/ai_reply_count\s*=\s*case/i)
    expect(body).toMatch(/last_inbound_at\s*<\s*NEW\.created_at\s*-\s*interval '24 hours'/i)
    expect(body).toMatch(/not\s+ai_autoreply_disabled/i)
    expect(body).toMatch(/then 0/i)
    // el resto del cuerpo de 059 se conserva
    expect(body).toMatch(/last_reply_at = GREATEST/i)
    expect(body).toMatch(/NEW\.status = 'failed'/i)
  })
})
