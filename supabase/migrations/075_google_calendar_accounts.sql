-- ============================================================
-- 075_google_calendar_accounts.sql
--
-- RQ2026-1002 Fase A: Google Calendar connection + availability
-- settings. One row per account (UNIQUE(account_id), like LeadFlow's
-- one-row-per-owner model — reconnecting replaces the row via upsert,
-- never duplicates it). Mirrors `social_accounts` (061) exactly: same
-- RLS shape (any account member can read/manage at the DB level; the
-- connect/disconnect/availability API routes are the ones that gate to
-- admin+, same layering as the Facebook/Instagram connect routes).
--
-- Availability fields (timezone/work_days/open_time/close_time/
-- slot_duration_minutes) are a single global schedule for the whole
-- account, not per-service — matches LeadFlow's own MVP scope,
-- confirmed with the user.
-- ============================================================

CREATE TABLE IF NOT EXISTS google_calendar_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  google_email TEXT NOT NULL,
  calendar_id TEXT NOT NULL DEFAULT 'primary',
  -- AES-256-GCM encrypted at rest via src/lib/whatsapp/encryption.ts,
  -- same as every other BYO/OAuth token in this project.
  refresh_token TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  timezone TEXT NOT NULL DEFAULT 'America/Lima',
  -- 0=Monday .. 6=Sunday, matching LeadFlow's convention.
  work_days INTEGER[] NOT NULL DEFAULT '{0,1,2,3,4}',
  open_time TIME NOT NULL DEFAULT '09:00',
  close_time TIME NOT NULL DEFAULT '18:00',
  slot_duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (slot_duration_minutes > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id)
);

ALTER TABLE google_calendar_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "account members manage own google calendar" ON google_calendar_accounts;
CREATE POLICY "account members manage own google calendar" ON google_calendar_accounts FOR ALL USING (
  account_id IN (SELECT account_id FROM profiles WHERE user_id = auth.uid())
);
