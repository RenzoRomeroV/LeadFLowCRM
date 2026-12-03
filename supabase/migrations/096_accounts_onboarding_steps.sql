-- Primeros pasos: per-account onboarding preferences.
--   onboarding_dismissed: step ids the admin marked "No lo uso".
--   onboarding_confirmed: step ids the admin marked "Ya lo hice" (payment).
-- RLS: the existing `accounts_update` policy (017) already restricts UPDATE
-- to admins via is_account_member(id, 'admin'); no new policy is needed.
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS onboarding_dismissed text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS onboarding_confirmed text[] NOT NULL DEFAULT '{}';
