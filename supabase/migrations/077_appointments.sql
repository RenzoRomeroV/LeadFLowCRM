-- ============================================================
-- 077_appointments.sql
--
-- RQ2026-1002 Fase B: the local appointments table — the source of
-- truth for the Calendario module (never read live from Google; same
-- design as LeadFlow's own crm_appointments).
--
-- Status model improves on LeadFlow's: LeadFlow has no "rescheduled"
-- status (it cancels + rebooks with a sentinel-text hack in a notes
-- field). Here, rescheduling marks the OLD row 'rescheduled' (with its
-- own reason) and creates a NEW row — linked via `rescheduled_to_id` —
-- so history stays intact and "rescheduled" is a real, queryable
-- status, not a hack. "Completed" is NOT a stored status: it's a
-- display-only state computed as `status = 'confirmed' AND end_at <
-- now()` (src/lib/appointments/status.ts) — avoids needing a sweeper
-- just to flip a status once time passes.
--
-- `contact_id` is nullable: a manually-booked appointment may have no
-- matching CRM contact; Fase D's chatbot-booked appointments will set
-- it from the WhatsApp conversation's contact.
-- ============================================================

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  client_name TEXT NOT NULL,
  client_email TEXT NOT NULL,
  client_phone TEXT,
  reason TEXT,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'rescheduled')),
  google_event_id TEXT,
  meet_link TEXT,
  reschedule_reason TEXT,
  cancel_reason TEXT,
  rescheduled_to_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_appointments_account_start ON appointments(account_id, start_at);

ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
CREATE POLICY appointments_select ON appointments FOR SELECT USING (is_account_member(account_id));
CREATE POLICY appointments_insert ON appointments FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY appointments_update ON appointments FOR UPDATE USING (is_account_member(account_id, 'agent'));
CREATE POLICY appointments_delete ON appointments FOR DELETE USING (is_account_member(account_id, 'agent'));
