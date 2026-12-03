-- ============================================================
-- 090_accounts_suspend_delete.sql
--
-- RQ2026-1003: SuperAdmin can suspend or soft-delete a customer
-- account. Both are timestamps, not booleans, so "when" is always on
-- hand for support/audit. Never a hard DELETE of tenant data — this
-- project's established convention (see Leads Web's own non-goals).
-- Enforced in getCurrentAccount() (src/lib/auth/account.ts), not in
-- middleware (see design doc — middleware has its own documented
-- fragility history and does no DB round-trip today).
-- ============================================================

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
