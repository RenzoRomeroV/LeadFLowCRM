-- ============================================================
-- 093_mfa.sql — Obligatory MFA foundation (RQ2026-1003 Fase E)
--
-- accounts.mfa_required: SuperAdmin-settable flag — every member of
-- a flagged account must complete TOTP enrollment (or verify an
-- existing factor) before using the app. Enforced in
-- getCurrentAccount(), same spot as suspended_at/deleted_at.
--
-- mfa_recovery_codes: single-use fallback codes for when a member
-- loses their authenticator device. Supabase's native TOTP
-- enroll/challenge/verify is used for the real factor (never
-- reimplemented here) — this table only backs the recovery-code
-- path, which has no built-in Supabase equivalent that doesn't
-- depend on an experimental, project-level server setting we can't
-- verify is enabled. Codes are stored hashed (SHA-256, same pattern
-- as account_invitations.token_hash) — a DB leak never exposes a
-- usable code.
-- ============================================================

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS mfa_required BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mfa_recovery_codes_user ON mfa_recovery_codes(user_id);

ALTER TABLE mfa_recovery_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mfa_recovery_codes_select ON mfa_recovery_codes;
DROP POLICY IF EXISTS mfa_recovery_codes_insert ON mfa_recovery_codes;
DROP POLICY IF EXISTS mfa_recovery_codes_update ON mfa_recovery_codes;

-- A member only ever reads/writes their OWN codes — this is personal
-- security data, not account-scoped, so is_account_member() doesn't
-- apply; auth.uid() = user_id is the whole policy.
CREATE POLICY mfa_recovery_codes_select ON mfa_recovery_codes FOR SELECT
  USING (auth.uid() = user_id);
CREATE POLICY mfa_recovery_codes_insert ON mfa_recovery_codes FOR INSERT
  WITH CHECK (auth.uid() = user_id);
-- UPDATE only ever flips used_at on one's own unused code (redemption).
CREATE POLICY mfa_recovery_codes_update ON mfa_recovery_codes FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
