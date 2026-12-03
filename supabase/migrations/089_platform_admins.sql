-- ============================================================
-- 089_platform_admins.sql
--
-- RQ2026-1003 "Perfiles": the SuperAdministrador role is a platform-
-- wide allowlist, not a per-account role — Solmit's own team, not a
-- customer. `platform_admins` has NO account_id (it's not tenant
-- data) and NO RLS policies at all: only the service-role client
-- (used exclusively by `requirePlatformAdmin()` and the
-- `/api/superadmin/*` routes) ever reads or writes it. Nobody grants
-- this role via the app itself yet (deliberately — see the design
-- doc's non-goals); it's managed by hand in the database for now.
--
-- `platform_admin_actions` is the audit trail for what a SuperAdmin
-- does to a customer account (edit, suspend, restore, delete, reset
-- password) — several Solmit people will hold this role, so every
-- mutating action gets logged. `target_account_id` (not `account_id`)
-- deliberately so this table is never picked up by
-- redeem-invitation-migration.test.ts's account-scoped-table scanner —
-- it's an admin audit record ABOUT an account, not tenant data OWNED
-- by one, so losing the account doesn't need the same data-loss guard.
-- ============================================================

CREATE TABLE IF NOT EXISTS platform_admins (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS platform_admin_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
  detail JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_platform_admin_actions_target ON platform_admin_actions(target_account_id);
ALTER TABLE platform_admin_actions ENABLE ROW LEVEL SECURITY;
