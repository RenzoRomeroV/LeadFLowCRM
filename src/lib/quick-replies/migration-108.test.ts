import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  join(__dirname, '..', '..', '..', 'supabase', 'migrations', '108_quick_reply_image.sql'),
  'utf8',
)

describe('migration 108 — imagen en respuestas rápidas', () => {
  it('adds an optional image to quick replies, idempotently', () => {
    expect(sql).toMatch(/alter table quick_replies add column if not exists media_url text/i)
  })

  it('adds no tables and no policies', () => {
    expect(sql).not.toMatch(/create table/i)
    expect(sql).not.toMatch(/create policy/i)
  })
})
