-- ============================================================
-- 097_pipeline_auto_move
--
-- Pipeline automático: el bot de WhatsApp crea negocios y los mueve
-- de etapa. Esta migración agrega:
--   1. Interruptores y criterios de configuración (todo apagado por defecto).
--   2. Candado humano en el negocio (ai_stage_locked).
--   3. Historial de movimientos (deal_stage_events).
--   4. Trigger que registra y bloquea los movimientos hechos por personas.
--   5. Funciones atómicas move_deal_stage / create_inbound_deal (solo service_role).
--   6. Nuevo tipo de notificación 'deal_stage_moved'.
-- Idempotente: se puede ejecutar varias veces.
-- ============================================================

-- ---- 1. Configuración del pipeline y de las etapas --------------------
-- Si la IA puede mover negocios de este pipeline.
ALTER TABLE pipelines
  ADD COLUMN IF NOT EXISTS ai_auto_move boolean not null default false;

-- Si los chats entrantes de WhatsApp crean negocio en este pipeline.
ALTER TABLE pipelines
  ADD COLUMN IF NOT EXISTS auto_create_from_whatsapp boolean not null default false;

-- Etapa a la que se mueve el negocio cuando se agenda una cita.
ALTER TABLE pipelines
  ADD COLUMN IF NOT EXISTS appointment_stage_id uuid references pipeline_stages(id) on delete set null;

-- Solo un pipeline por cuenta puede crear negocios desde WhatsApp.
CREATE UNIQUE INDEX IF NOT EXISTS pipelines_one_auto_create_per_account
  ON pipelines(account_id) WHERE auto_create_from_whatsapp;

-- Criterio (texto libre) que la IA lee para decidir si mueve a esta etapa.
ALTER TABLE pipeline_stages
  ADD COLUMN IF NOT EXISTS auto_move_criteria text;

-- ---- 2. Candado humano ------------------------------------------------
-- Cuando una persona mueve el negocio, la IA deja de moverlo.
ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS ai_stage_locked boolean not null default false;

-- ---- 3. Historial de movimientos --------------------------------------
CREATE TABLE IF NOT EXISTS deal_stage_events (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts(id) on delete cascade,
  deal_id       uuid not null references deals(id) on delete cascade,
  from_stage_id uuid references pipeline_stages(id) on delete set null,
  to_stage_id   uuid references pipeline_stages(id) on delete set null,
  actor         text not null check (actor in ('ai', 'system', 'user')),
  actor_user_id uuid references auth.users(id) on delete set null,
  reason        text,
  created_at    timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS idx_deal_stage_events_deal
  ON deal_stage_events(deal_id, created_at desc);

ALTER TABLE deal_stage_events ENABLE ROW LEVEL SECURITY;

-- Los miembros de la cuenta pueden leer. No hay políticas de
-- insert/update/delete: solo el trigger y las funciones SECURITY DEFINER escriben.
DROP POLICY IF EXISTS deal_stage_events_select ON deal_stage_events;
CREATE POLICY deal_stage_events_select ON deal_stage_events
  FOR SELECT USING (is_account_member(account_id));

-- ---- 4. Trigger: movimientos humanos ----------------------------------
-- Si una persona (sesión de usuario, auth.uid() no nulo) cambia la etapa,
-- se activa el candado y se registra el evento. Las llamadas con
-- service_role (IA/sistema) tienen auth.uid() nulo y no pasan por aquí.
CREATE OR REPLACE FUNCTION deals_record_human_move()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND old.stage_id IS DISTINCT FROM new.stage_id THEN
    new.ai_stage_locked := true;
    INSERT INTO deal_stage_events (
      account_id, deal_id, from_stage_id, to_stage_id, actor, actor_user_id
    ) VALUES (
      new.account_id, new.id, old.stage_id, new.stage_id, 'user', auth.uid()
    );
  END IF;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS deals_record_human_move ON deals;
CREATE TRIGGER deals_record_human_move
  BEFORE UPDATE OF stage_id ON deals
  FOR EACH ROW EXECUTE FUNCTION deals_record_human_move();

-- ---- 5. Funciones atómicas --------------------------------------------
-- move_deal_stage: mueve un negocio hacia adelante. Devuelve 'moved' o el
-- motivo del rechazo (primer fallo en el orden de validación).
CREATE OR REPLACE FUNCTION move_deal_stage(
  p_deal_id uuid,
  p_to_stage_id uuid,
  p_actor text,
  p_reason text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deal deals%ROWTYPE;
  v_to_pipeline uuid;
  v_to_position integer;
  v_from_position integer;
  v_ai_auto_move boolean;
  v_criteria text;
BEGIN
  IF p_actor IS NULL OR p_actor NOT IN ('ai', 'system') THEN
    RAISE EXCEPTION 'move_deal_stage: p_actor debe ser ai o system';
  END IF;

  -- Bloquea la fila para serializar movimientos concurrentes.
  SELECT * INTO v_deal FROM deals WHERE id = p_deal_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  IF v_deal.status IS DISTINCT FROM 'open' THEN
    RETURN 'not_open';
  END IF;

  SELECT pipeline_id, position INTO v_to_pipeline, v_to_position
    FROM pipeline_stages WHERE id = p_to_stage_id;
  IF NOT FOUND OR v_to_pipeline IS DISTINCT FROM v_deal.pipeline_id THEN
    RETURN 'wrong_pipeline';
  END IF;

  SELECT position INTO v_from_position
    FROM pipeline_stages WHERE id = v_deal.stage_id;
  IF v_from_position IS NOT NULL AND v_to_position <= v_from_position THEN
    RETURN 'not_forward';
  END IF;

  -- Reglas extra solo para la IA.
  IF p_actor = 'ai' THEN
    SELECT ai_auto_move INTO v_ai_auto_move FROM pipelines WHERE id = v_deal.pipeline_id;
    IF NOT coalesce(v_ai_auto_move, false) THEN
      RETURN 'ai_disabled';
    END IF;

    SELECT auto_move_criteria INTO v_criteria FROM pipeline_stages WHERE id = p_to_stage_id;
    IF v_criteria IS NULL OR btrim(v_criteria) = '' THEN
      RETURN 'no_criteria';
    END IF;

    IF v_deal.ai_stage_locked THEN
      RETURN 'locked';
    END IF;
  END IF;

  UPDATE deals
     SET stage_id = p_to_stage_id, updated_at = now()
   WHERE id = p_deal_id;

  INSERT INTO deal_stage_events (
    account_id, deal_id, from_stage_id, to_stage_id, actor, reason
  ) VALUES (
    v_deal.account_id, p_deal_id, v_deal.stage_id, p_to_stage_id, p_actor, p_reason
  );

  RETURN 'moved';
END;
$$;

-- create_inbound_deal: crea el negocio de un contacto que escribe por
-- WhatsApp. Devuelve el id, o null si no corresponde crearlo.
CREATE OR REPLACE FUNCTION create_inbound_deal(
  p_account_id uuid,
  p_contact_id uuid,
  p_conversation_id uuid,
  p_title text,
  p_user_id uuid
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pipeline_id uuid;
  v_stage_id uuid;
  v_currency text;
  v_deal_id uuid;
BEGIN
  -- Serializa por contacto para evitar negocios duplicados en mensajes simultáneos.
  PERFORM pg_advisory_xact_lock(hashtext('inbound_deal:' || p_contact_id));

  SELECT id INTO v_pipeline_id
    FROM pipelines
   WHERE account_id = p_account_id AND auto_create_from_whatsapp
   LIMIT 1;
  IF v_pipeline_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_stage_id
    FROM pipeline_stages
   WHERE pipeline_id = v_pipeline_id
   ORDER BY position ASC, created_at ASC
   LIMIT 1;
  IF v_stage_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Ya tiene un negocio abierto en cualquier pipeline de la cuenta.
  IF EXISTS (
    SELECT 1 FROM deals
     WHERE account_id = p_account_id
       AND contact_id = p_contact_id
       AND status = 'open'
  ) THEN
    RETURN NULL;
  END IF;

  SELECT default_currency INTO v_currency FROM accounts WHERE id = p_account_id;

  INSERT INTO deals (
    account_id, user_id, pipeline_id, stage_id, contact_id,
    conversation_id, title, value, currency, status
  ) VALUES (
    p_account_id, p_user_id, v_pipeline_id, v_stage_id, p_contact_id,
    p_conversation_id, p_title, 0, coalesce(v_currency, 'USD'), 'open'
  ) RETURNING id INTO v_deal_id;

  INSERT INTO deal_stage_events (
    account_id, deal_id, from_stage_id, to_stage_id, actor, reason
  ) VALUES (
    p_account_id, v_deal_id, NULL, v_stage_id, 'system', 'Escribió por WhatsApp'
  );

  RETURN v_deal_id;
END;
$$;

-- Solo el backend (service_role) puede llamarlas.
REVOKE EXECUTE ON FUNCTION move_deal_stage(uuid, uuid, text, text) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION create_inbound_deal(uuid, uuid, uuid, text, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION move_deal_stage(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION create_inbound_deal(uuid, uuid, uuid, text, uuid) TO service_role;

-- ---- 6. Tipo de notificación ------------------------------------------
-- Reemplaza el CHECK de notifications.type (se busca su nombre real).
DO $$
DECLARE
  v_name text;
BEGIN
  FOR v_name IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.notifications'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%conversation_assigned%'
  LOOP
    EXECUTE format('ALTER TABLE notifications DROP CONSTRAINT %I', v_name);
  END LOOP;

  ALTER TABLE notifications
    ADD CONSTRAINT notifications_type_check
    CHECK (type IN ('conversation_assigned', 'deal_stage_moved'));
END $$;
