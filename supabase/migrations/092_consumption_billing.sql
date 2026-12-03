-- ============================================================
-- 092_consumption_billing.sql
--
-- RQ2026-1003 Fase C: the per-account monthly quota (S/80 by default,
-- editable per account — some clients may be on a different plan) and
-- a single-row platform-wide settings table holding the USD→PEN rate
-- (fixed, editable by a SuperAdmin in the UI — never a live feed, per
-- the design doc).
-- ============================================================

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS monthly_fee_pen NUMERIC NOT NULL DEFAULT 80;

CREATE TABLE IF NOT EXISTS platform_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id), -- singleton row
  usd_to_pen_rate NUMERIC NOT NULL DEFAULT 3.80,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO platform_settings (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;

ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
-- No policies — service-role only, same as platform_admins.
