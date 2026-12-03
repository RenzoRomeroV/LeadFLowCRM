import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  join(__dirname, '..', '..', '..', 'supabase', 'migrations', '106_prospecting.sql'),
  'utf8',
)

const TABLES = ['prospect_searches', 'prospects', 'prospect_opt_outs', 'prospect_campaigns', 'prospecting_settings']

describe('migration 106 — Captador de Clientes (prospección)', () => {
  it('creates every table idempotently, scoped to an account', () => {
    for (const table of TABLES) {
      expect(sql).toMatch(new RegExp(`create table if not exists ${table} \\(`, 'i'))
      expect(sql).toMatch(new RegExp(`alter table ${table} enable row level security`, 'i'))
    }
    expect(sql.match(/account_id uuid (primary key )?not null references accounts\(id\) on delete cascade/gi)?.length).toBe(5)
  })

  it('never stores the same business or the same opt-out twice per account', () => {
    expect(sql).toMatch(/unique \(account_id, place_id\)/i)
    expect(sql).toMatch(/unique \(account_id, phone_normalized\)/i)
  })

  it('pins the allowed states', () => {
    expect(sql).toMatch(/status text not null default 'new' check \(status in \('new', 'approved', 'discarded', 'queued', 'sent', 'replied', 'interested', 'not_interested', 'opted_out', 'failed', 'existing_contact'\)\)/i)
    expect(sql).toMatch(/phone_kind text not null check \(phone_kind in \('mobile', 'landline', 'none'\)\)/i)
    expect(sql).toMatch(/route text not null check \(route in \('whatsapp', 'calls'\)\)/i)
    expect(sql).toMatch(/offer text not null check \(offer in \('web', 'automation'\)\)/i)
    expect(sql).toMatch(/call_status text check \(call_status in \('pending', 'no_answer', 'interested', 'not_interested', 'call_back'\)\)/i)
    expect(sql).toMatch(/status text not null default 'draft' check \(status in \('draft', 'running', 'paused', 'finished'\)\)/i)
  })

  it('has per-account pacing defaults (5 min, 30/day, 9–18 Mon–Sat, Lima)', () => {
    expect(sql).toMatch(/interval_minutes integer not null default 5/i)
    expect(sql).toMatch(/daily_limit integer not null default 30/i)
    expect(sql).toMatch(/window_start time not null default '09:00'/i)
    expect(sql).toMatch(/window_end time not null default '18:00'/i)
    expect(sql).toMatch(/window_days integer\[\] not null default '\{1,2,3,4,5,6\}'/i)
    expect(sql).toMatch(/timezone text not null default 'America\/Lima'/i)
  })

  // Final review: a browser UPDATE policy let an agent bypass the API's
  // checks (e.g. existing_contact → approved, or edit a phone to dodge the
  // opt-out). Every write goes through the API routes (service role).
  it('gives members read access only; all writes go through the server', () => {
    for (const table of TABLES) {
      expect(sql).toMatch(new RegExp(`create policy ${table}_select on ${table} for select using \\(is_account_member\\(account_id\\)\\)`, 'i'))
    }
    expect(sql).not.toMatch(/create policy \w+ on \w+ for (insert|update|delete|all)/i)
  })

  it('tracks the failure streak and the last resume for the sender', () => {
    expect(sql).toMatch(/consecutive_failures integer not null default 0/i)
    expect(sql).toMatch(/rate_check_since timestamptz/i)
  })

  // Final review: two Google places sharing one mobile both got a template.
  it('never sends twice to the same phone, nor to a phone that is already a CRM contact', () => {
    const claim = sql.slice(sql.search(/create or replace function public\.claim_prospect_send/i))
    expect(claim).toMatch(/set status = 'existing_contact'[\s\S]*?from contacts ct[\s\S]*?ct\.id <> p\.contact_id/i)
    expect(claim).toMatch(/set status = 'discarded', error = 'duplicate_phone'/i)
    expect(claim).toMatch(/o\.phone_normalized = p\.phone_normalized[\s\S]*?o\.status in \('queued', 'sent', 'replied', 'interested', 'not_interested', 'opted_out'\)/i)
  })

  it('claims one send slot + one prospect atomically, for the service role only', () => {
    expect(sql).toMatch(/create or replace function public\.claim_prospect_send\(p_account_id uuid\)/i)
    expect(sql).toMatch(/for update of p skip locked/i)
    // The account's pacing row is locked first: concurrent cron ticks serialize on it.
    expect(sql).toMatch(/from prospecting_settings s where s\.account_id = p_account_id for update;/i)
    expect(sql).toMatch(/make_interval\(mins => /i)
    expect(sql).toMatch(/revoke all on function public\.claim_prospect_send\(uuid\) from public, anon, authenticated/i)
    expect(sql).toMatch(/grant execute on function public\.claim_prospect_send\(uuid\) to service_role/i)
  })

  it('keeps redeem_invitation guarding the new tables', () => {
    expect(sql).toMatch(/create or replace function public\.redeem_invitation\(/i)
  })
})
