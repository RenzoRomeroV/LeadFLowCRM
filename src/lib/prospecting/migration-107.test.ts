import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(join(__dirname, '..', '..', '..', 'supabase', 'migrations', '107_prospecting_jobs_geo.sql'), 'utf8')

describe('migration 107 — Captador fase 2 (búsquedas en segundo plano, distrito y ubicación)', () => {
  it('stores rubro, district and Google location on each prospect, idempotently', () => {
    for (const col of ['rubro text', 'ubigeo text', 'district text', 'lat double precision', 'lng double precision']) {
      expect(sql).toMatch(new RegExp(`alter table prospects add column if not exists ${col}`, 'i'))
    }
    expect(sql).toMatch(/create index if not exists \w+ on prospects\s*\(account_id, ubigeo\)/i)
  })

  it('turns a search into a resumable job', () => {
    expect(sql).toMatch(/alter table prospect_searches add column if not exists status text not null default 'done'/i)
    expect(sql).toMatch(/check \(status in \('queued', 'running', 'done', 'capped', 'failed'\)\)/i)
    for (const col of [
      "combos jsonb not null default '\\[\\]'",
      'next_index integer not null default 0',
      'found_count integer not null default 0',
      'new_whatsapp integer not null default 0',
      'new_calls integer not null default 0',
      'existing_contacts integer not null default 0',
      'opted_out integer not null default 0',
      'duplicates integer not null default 0',
      'error text',
      'locked_until timestamptz',
      'finished_at timestamptz',
    ]) {
      expect(sql).toMatch(new RegExp(`alter table prospect_searches add column if not exists ${col}`, 'i'))
    }
  })

  it('adds no tables and no browser write policies', () => {
    expect(sql).not.toMatch(/create table/i)
    expect(sql).not.toMatch(/create policy/i)
  })
})
