-- ============================================================
-- 081_conversations_pending_appointment.sql
--
-- RQ2026-1002 Fase D: scratch space for a chatbot-proposed appointment
-- awaiting the customer's WhatsApp button confirmation. One pending
-- draft per conversation at a time (mirrors ai_handoff_summary's
-- "one scratch field per AI capability" shape rather than a new table
-- — there is no history/listing need for a draft that only exists
-- between "model proposed it" and "customer tapped a button").
--
-- Shape written/read by src/lib/ai/auto-reply.ts and the webhook's
-- appointment-confirmation handler:
--   { clientName, clientEmail, reason, startIso, endIso, createdAt }
-- ============================================================

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS pending_appointment JSONB;
