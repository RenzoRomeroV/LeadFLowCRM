-- ============================================================
-- 101_payments_followup
--
-- Cobros fase 3: seguimiento automático del pago y aviso al encargado
-- por WhatsApp. Todo apagado por defecto. Idempotente.
--   1. payment_settings: opciones de seguimiento y de aviso por WhatsApp.
--   2. payments: marcas de recordatorio / seguimiento ya enviados.
-- ============================================================

ALTER TABLE payment_settings
  ADD COLUMN IF NOT EXISTS followup_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS followup_reminder_minutes integer NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS followup_message text,
  ADD COLUMN IF NOT EXISTS followup_template_name text,
  ADD COLUMN IF NOT EXISTS approver_whatsapp_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS approver_template_name text,
  -- { "<auth user id>": "51XXXXXXXXX" }
  ADD COLUMN IF NOT EXISTS approver_phones jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payment_settings_followup_minutes_check'
  ) THEN
    ALTER TABLE payment_settings
      ADD CONSTRAINT payment_settings_followup_minutes_check
      CHECK (followup_reminder_minutes BETWEEN 15 AND 1380);
  END IF;
END $$;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS followup_sent_at timestamptz;

-- ============================================================
-- 3. Reinicio del tope de respuestas de la IA con CUALQUIER mensaje del
--    cliente (botón de plantilla, nota de voz, sticker...), no solo texto.
--    Mismo cuerpo que 059_dashboard_overview.sql; lo único nuevo es que, al
--    entrar un mensaje del cliente tras más de 24 h de silencio y con la IA
--    no pausada, ai_reply_count vuelve a 0 en el mismo UPDATE (atómico: los
--    valores de la derecha son los de la fila anterior).
-- ============================================================
CREATE OR REPLACE FUNCTION public.track_conversation_message_times()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.sender_type = 'customer' THEN
      UPDATE conversations
      SET last_inbound_at = GREATEST(COALESCE(last_inbound_at, NEW.created_at), NEW.created_at),
          ai_reply_count = CASE
            WHEN last_inbound_at IS NOT NULL
              AND last_inbound_at < NEW.created_at - interval '24 hours'
              AND NOT ai_autoreply_disabled
            THEN 0
            ELSE ai_reply_count
          END
      WHERE id = NEW.conversation_id;
    ELSIF (NEW.sender_type = 'agent' OR NEW.ai_generated) AND NEW.status IS DISTINCT FROM 'failed' THEN
      UPDATE conversations
      SET last_reply_at = GREATEST(COALESCE(last_reply_at, NEW.created_at), NEW.created_at)
      WHERE id = NEW.conversation_id;
    END IF;
  ELSIF NEW.status = 'failed'
    AND OLD.status IS DISTINCT FROM 'failed'
    AND (NEW.sender_type = 'agent' OR NEW.ai_generated) THEN
    UPDATE conversations
    SET last_reply_at = (
      SELECT max(m.created_at)
      FROM messages m
      WHERE m.conversation_id = NEW.conversation_id
        AND (m.sender_type = 'agent' OR m.ai_generated)
        AND m.status <> 'failed'
    )
    WHERE id = NEW.conversation_id;
  END IF;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.track_conversation_message_times() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.track_conversation_message_times() FROM PUBLIC, anon, authenticated;
