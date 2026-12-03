-- ============================================================
-- 084_whatsapp_config_display_phone_number.sql
--
-- RQ2026-1004 Leads Web: landing pages need the account's active
-- WhatsApp number to build their "enviar WhatsApp" button link. Meta's
-- `phone_number_id` is an internal id, not the dialable number — cache
-- the human-readable `display_phone_number` (already fetched by
-- verifyPhoneNumber() on every connect/save) so the public
-- whatsapp-number endpoint never needs a live Meta call.
-- ============================================================

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS display_phone_number TEXT;
