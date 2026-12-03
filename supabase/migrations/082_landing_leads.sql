-- ============================================================
-- 082_landing_leads.sql
--
-- RQ2026-1004 Módulo de Leads Web: one row per visit/capture from a
-- landing page's chat widget (name/phone/email/product + transcript).
-- Deliberately separate from `contacts` — a contact is deduped by
-- phone across visits, but every visit's own transcript and raw
-- capture data is kept here so no lead is ever lost, even when the
-- visitor's product has no matching Pipeline yet (see the capture
-- endpoint's "never drop a lead" behavior).
-- ============================================================

CREATE TABLE IF NOT EXISTS landing_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  project TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  transcript JSONB NOT NULL DEFAULT '[]',
  website TEXT,
  ai_problem TEXT,
  ai_proposed_idea TEXT,
  wants_meeting BOOLEAN NOT NULL DEFAULT FALSE,
  source_page TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_landing_leads_account_created ON landing_leads(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_landing_leads_project ON landing_leads(account_id, project);

ALTER TABLE landing_leads ENABLE ROW LEVEL SECURITY;
CREATE POLICY landing_leads_select ON landing_leads FOR SELECT USING (is_account_member(account_id));
CREATE POLICY landing_leads_insert ON landing_leads FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY landing_leads_update ON landing_leads FOR UPDATE USING (is_account_member(account_id, 'agent'));
CREATE POLICY landing_leads_delete ON landing_leads FOR DELETE USING (is_account_member(account_id, 'agent'));
