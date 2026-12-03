-- ============================================================
-- 100_prices
--
-- Precios consistentes (fase 2). Esta migración agrega:
--   1. ai_price_settings: configuración por cuenta (apagado por defecto).
--   2. price_conflicts: precios contradictorios detectados (lo escribe el servidor).
--   3. price_questions: dudas de precio escaladas a un aprobador (lo escribe el servidor).
--   4. Nuevo tipo de notificación 'price_question'.
--   5. Guarda de redeem_invitation extendida a ai_price_settings.
-- Idempotente: se puede ejecutar varias veces.
-- ============================================================

-- ---- 1. Configuración -------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_price_settings (
  account_id               uuid primary key references accounts(id) on delete cascade,
  use_products             boolean not null default false,
  verify_prices            boolean not null default true,
  conflict_action          text not null default 'ask_approver'
                             check (conflict_action in ('ask_approver', 'handoff')),
  approver_timeout_minutes integer not null default 10
                             check (approver_timeout_minutes between 1 and 240),
  updated_at               timestamptz not null default now()
);

-- Anti-rebote del escaneo de conflictos (se escribe desde el servidor).
ALTER TABLE ai_price_settings ADD COLUMN IF NOT EXISTS last_scan_at timestamptz;

ALTER TABLE ai_price_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_price_settings_select ON ai_price_settings;
CREATE POLICY ai_price_settings_select ON ai_price_settings
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS ai_price_settings_insert ON ai_price_settings;
CREATE POLICY ai_price_settings_insert ON ai_price_settings
  FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_price_settings_update ON ai_price_settings;
CREATE POLICY ai_price_settings_update ON ai_price_settings
  FOR UPDATE USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS ai_price_settings_delete ON ai_price_settings;
CREATE POLICY ai_price_settings_delete ON ai_price_settings
  FOR DELETE USING (is_account_member(account_id, 'admin'));

-- ---- 2. Conflictos de precio ------------------------------------------
-- mentions: [{ source: 'instructions'|'knowledge', document_id: uuid|null,
--              price: number, excerpt: string }]
CREATE TABLE IF NOT EXISTS price_conflicts (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null references accounts(id) on delete cascade,
  product_id     uuid references products(id) on delete set null,
  product_name   text not null,
  product_price  numeric(12,2),
  mentions       jsonb not null default '[]',
  status         text not null default 'open'
                   check (status in ('open', 'resolved', 'ignored')),
  resolved_price numeric(12,2),
  resolved_by    uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Un solo conflicto abierto por producto (sin distinguir mayúsculas).
CREATE UNIQUE INDEX IF NOT EXISTS price_conflicts_one_open_per_product
  ON price_conflicts (account_id, lower(product_name))
  WHERE status = 'open';

ALTER TABLE price_conflicts ENABLE ROW LEVEL SECURITY;

-- Solo lectura para miembros: los conflictos los escribe el servidor (service role).
DROP POLICY IF EXISTS price_conflicts_select ON price_conflicts;
CREATE POLICY price_conflicts_select ON price_conflicts
  FOR SELECT USING (is_account_member(account_id));

-- ---- 3. Dudas de precio -----------------------------------------------
CREATE TABLE IF NOT EXISTS price_questions (
  id              uuid primary key default gen_random_uuid(),
  account_id      uuid not null references accounts(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  contact_id      uuid references contacts(id) on delete set null,
  conflict_id     uuid references price_conflicts(id) on delete set null,
  product_name    text not null,
  options         numeric(12,2)[] not null default '{}',
  status          text not null default 'pending'
                    check (status in ('pending', 'answered', 'handed_off', 'cancelled')),
  answer          numeric(12,2),
  answered_by     uuid references auth.users(id) on delete set null,
  next_check_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Una sola duda pendiente por conversación.
CREATE UNIQUE INDEX IF NOT EXISTS price_questions_one_pending_per_conversation
  ON price_questions (conversation_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_price_questions_next_check
  ON price_questions (next_check_at) WHERE status = 'pending';

ALTER TABLE price_questions ENABLE ROW LEVEL SECURITY;

-- Solo lectura para miembros: las respuestas pasan por rutas del servidor.
DROP POLICY IF EXISTS price_questions_select ON price_questions;
CREATE POLICY price_questions_select ON price_questions
  FOR SELECT USING (is_account_member(account_id));

-- updated_at se mantiene solo (misma función que usan las demás tablas).
DROP TRIGGER IF EXISTS set_updated_at ON ai_price_settings;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON ai_price_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS set_updated_at ON price_conflicts;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON price_conflicts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS set_updated_at ON price_questions;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON price_questions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ---- 4. Tipo de notificación ------------------------------------------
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
    CHECK (type IN ('conversation_assigned', 'deal_stage_moved', 'payment_review', 'price_question'));
END $$;

-- ---- 5. Guarda de redeem_invitation -------------------------------------
-- Igual a la definición de 099 más ai_price_settings (configuración real del
-- admin). price_questions cuelga de conversations (ON DELETE CASCADE) y
-- price_conflicts es dato derivado que se regenera con un barrido.
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM social_accounts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM products WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM social_posts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM google_calendar_accounts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM appointments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM landing_leads WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ad_attributions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ad_spend WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM payment_settings WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM payment_methods WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_price_settings WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
