-- ============================================================
-- 102_automation_no_reply_timeout
--
-- Disparador de automatizaciones "Sin respuesta del cliente"
-- (trigger_type = 'no_reply_timeout', trigger_config {"hours": 1..23}).
--
-- automations.trigger_type es TEXT sin CHECK (006_automations.sql), asi
-- que el valor nuevo no necesita cambio de restriccion. Solo hace falta
-- la tabla de dedupe: una fila por (automatizacion, conversacion, ancla),
-- donde el ancla es la fecha del ultimo mensaje del negocio. El cron
-- reclama con INSERT ... ON CONFLICT DO NOTHING antes de ejecutar, asi un
-- mismo silencio dispara una sola vez; si el cliente responde y vuelve a
-- callar, el ancla cambia y puede volver a disparar.
--
-- Solo service role: sin politicas para el navegador. Idempotente.
-- ============================================================

CREATE TABLE IF NOT EXISTS automation_timeout_runs (
  automation_id UUID NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  anchor_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT automation_timeout_runs_unique
    UNIQUE (automation_id, conversation_id, anchor_at)
);

CREATE INDEX IF NOT EXISTS idx_automation_timeout_runs_conversation
  ON automation_timeout_runs(conversation_id);

ALTER TABLE automation_timeout_runs ENABLE ROW LEVEL SECURITY;
-- Sin politicas para usuarios autenticados: todo acceso es del servidor
-- con la service-role key (mismo patron que automation_pending_executions).
