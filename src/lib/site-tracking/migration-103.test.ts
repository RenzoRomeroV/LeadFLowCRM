import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  join(__dirname, '..', '..', '..', 'supabase', 'migrations', '103_site_tracking.sql'),
  'utf8',
)

describe('migration 103 — site tracking (Tracking Solmit etapa 2)', () => {
  it('creates the four tables idempotently', () => {
    for (const table of ['site_visitors', 'site_sessions', 'site_events', 'site_ip_geo']) {
      expect(sql).toMatch(new RegExp(`create table if not exists ${table} \\(`, 'i'))
    }
  })

  it('keys visitors and sessions by the browser ids, events by bigserial, geo by ip', () => {
    expect(sql).toMatch(/create table if not exists site_visitors \(\s*id uuid primary key,/i)
    expect(sql).toMatch(/create table if not exists site_sessions \(\s*id uuid primary key,/i)
    expect(sql).toMatch(/create table if not exists site_events \(\s*id bigserial primary key,/i)
    expect(sql).toMatch(/create table if not exists site_ip_geo \(\s*ip text primary key,/i)
  })

  it('has the spec columns', () => {
    for (const col of [
      'first_seen_at timestamptz',
      'sessions_count integer',
      'duration_s integer',
      'active_s integer',
      'ip_source text',
      'utm_campaign text',
      'landing_path text',
      'pages_count integer',
      'clicks_count integer',
      'chat_opened boolean',
      'link_section text',
      'link_type text',
      'looked_up_at timestamptz',
    ]) {
      expect(sql.toLowerCase()).toContain(col)
    }
    expect(sql).toMatch(/ip_source text check \(ip_source in \('server', 'client'\)\)/i)
  })

  it('uses sensible ON DELETE rules', () => {
    expect(sql).toMatch(/visitor_id uuid not null references site_visitors\(id\) on delete cascade/i)
    expect(sql).toMatch(/session_id uuid not null references site_sessions\(id\) on delete cascade/i)
    expect(sql).toMatch(/account_id uuid not null references accounts\(id\) on delete cascade/i)
    expect(sql).toMatch(/lead_id uuid references landing_leads\(id\) on delete set null/i)
  })

  it('indexes events by (account_id, ts desc) and session_id', () => {
    expect(sql).toMatch(/on site_events\(account_id, ts desc\)/i)
    expect(sql).toMatch(/on site_events\(session_id\)/i)
  })

  it('adds the lead link columns to landing_leads idempotently', () => {
    expect(sql).toMatch(/alter table landing_leads add column if not exists visitor_id uuid;/i)
    expect(sql).toMatch(/alter table landing_leads add column if not exists session_id uuid;/i)
  })

  it('enables RLS on every new table with no browser policy (service role only)', () => {
    for (const table of ['site_visitors', 'site_sessions', 'site_events', 'site_ip_geo']) {
      expect(sql).toMatch(new RegExp(`alter table ${table} enable row level security`, 'i'))
    }
    expect(sql).not.toMatch(/create policy/i)
  })

  it('exposes its functions to the service role only', () => {
    for (const fn of ['site_track_ingest', 'site_tracking_stats', 'site_tracking_purge']) {
      expect(sql).toMatch(new RegExp(`create or replace function ${fn}\\(`, 'i'))
      expect(sql).toMatch(new RegExp(`revoke all on function ${fn}\\([^)]*\\) from public, anon, authenticated`, 'i'))
      expect(sql).toMatch(new RegExp(`grant execute on function ${fn}\\([^)]*\\) to service_role`, 'i'))
    }
    expect(sql).not.toMatch(/security definer/i)
  })

  it('never lets a session be hijacked by another visitor id', () => {
    expect(sql).toMatch(/where s\.visitor_id = excluded\.visitor_id/i)
  })
})
