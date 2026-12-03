-- ============================================================
-- 085_accounts_leads_web_user_id.sql
--
-- RQ2026-1004 Leads Web: the module is visible to exactly one
-- designated member of the account, not gated by role like every
-- other module. NULL (the default) means "nobody can see it yet" —
-- every gate (sidebar, page, API) must treat unset as deny, never as
-- "everyone can see it."
-- ============================================================

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS leads_web_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
