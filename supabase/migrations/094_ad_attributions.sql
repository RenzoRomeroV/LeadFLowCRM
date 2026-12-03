-- ============================================================
-- 094_ad_attributions.sql — Rendimiento de Publicidad, Fase 1
-- (RQ2026-1005)
--
-- ad_attributions: una fila por cada clic detectado en un anuncio
-- "Click to WhatsApp" — de solo inserción, nunca solo el primero por
-- contacto (un contacto puede volver a interesarse vía un anuncio
-- distinto más adelante; ver el design doc). Solo el webhook
-- (service role) inserta; no hay política de INSERT para
-- authenticated/anon.
--
-- ad_spend: gasto manual, acumulado, editable por (account_id, ad_id)
-- — nunca un monto inventado si el usuario no lo puso.
-- ============================================================

CREATE TABLE IF NOT EXISTS ad_attributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  ad_id TEXT NOT NULL,
  headline TEXT,
  body TEXT,
  source_url TEXT,
  media_type TEXT,
  ctwa_clid TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ad_attributions_account_ad ON ad_attributions(account_id, ad_id);
CREATE INDEX IF NOT EXISTS idx_ad_attributions_contact ON ad_attributions(contact_id, captured_at DESC);

ALTER TABLE ad_attributions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ad_attributions_select ON ad_attributions;
CREATE POLICY ad_attributions_select ON ad_attributions FOR SELECT USING (is_account_member(account_id));

CREATE TABLE IF NOT EXISTS ad_spend (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  ad_id TEXT NOT NULL,
  label TEXT,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'PEN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(account_id, ad_id)
);

ALTER TABLE ad_spend ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ad_spend_select ON ad_spend;
DROP POLICY IF EXISTS ad_spend_insert ON ad_spend;
DROP POLICY IF EXISTS ad_spend_update ON ad_spend;
CREATE POLICY ad_spend_select ON ad_spend FOR SELECT USING (is_account_member(account_id));
CREATE POLICY ad_spend_insert ON ad_spend FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY ad_spend_update ON ad_spend FOR UPDATE USING (is_account_member(account_id, 'admin'));
