-- ============================================================
-- 099_payments
--
-- Cobros por el chat (Yape/Plin). Esta migración agrega:
--   1. payment_settings: configuración por cuenta (todo apagado por defecto).
--   2. payment_methods: números/QR de Yape y Plin de la cuenta.
--   3. payments: cada cobro y su estado; nunca se confirma sin una persona.
--   4. Nuevo tipo de notificación 'payment_review'.
-- Idempotente: se puede ejecutar varias veces.
-- ============================================================

-- ---- 1. Configuración -------------------------------------------------
CREATE TABLE IF NOT EXISTS payment_settings (
  account_id               uuid primary key references accounts(id) on delete cascade,
  enabled                  boolean not null default false,
  bot_sends_methods        boolean not null default false,
  ai_reviews_vouchers      boolean not null default false,
  approver_user_ids        uuid[] not null default '{}',
  backup_user_id           uuid references auth.users(id) on delete set null,
  retry_minutes            integer not null default 5
                             check (retry_minutes between 1 and 120),
  approver_timeout_minutes integer not null default 10
                             check (approver_timeout_minutes between 1 and 240),
  amount_tolerance         numeric(12,2) not null default 0
                             check (amount_tolerance >= 0),
  confirm_stage_id         uuid references pipeline_stages(id) on delete set null,
  confirm_tag_id           uuid references tags(id) on delete set null,
  pending_message          text,
  confirmed_message        text,
  not_received_message     text,
  handoff_message          text,
  result_template_name     text,
  updated_at               timestamptz not null default now()
);

ALTER TABLE payment_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_settings_select ON payment_settings;
CREATE POLICY payment_settings_select ON payment_settings
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS payment_settings_insert ON payment_settings;
CREATE POLICY payment_settings_insert ON payment_settings
  FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS payment_settings_update ON payment_settings;
CREATE POLICY payment_settings_update ON payment_settings
  FOR UPDATE USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS payment_settings_delete ON payment_settings;
CREATE POLICY payment_settings_delete ON payment_settings
  FOR DELETE USING (is_account_member(account_id, 'admin'));

-- ---- 2. Métodos de cobro ----------------------------------------------
CREATE TABLE IF NOT EXISTS payment_methods (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references accounts(id) on delete cascade,
  kind          text not null check (kind in ('yape', 'plin')),
  phone         text not null,
  holder_name   text not null,
  qr_image_path text,
  instructions  text,
  active        boolean not null default true,
  position      integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS idx_payment_methods_account
  ON payment_methods(account_id, position);

ALTER TABLE payment_methods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_methods_select ON payment_methods;
CREATE POLICY payment_methods_select ON payment_methods
  FOR SELECT USING (is_account_member(account_id));

DROP POLICY IF EXISTS payment_methods_insert ON payment_methods;
CREATE POLICY payment_methods_insert ON payment_methods
  FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS payment_methods_update ON payment_methods;
CREATE POLICY payment_methods_update ON payment_methods
  FOR UPDATE USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS payment_methods_delete ON payment_methods;
CREATE POLICY payment_methods_delete ON payment_methods
  FOR DELETE USING (is_account_member(account_id, 'admin'));

-- ---- 3. Pagos ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id                  uuid primary key default gen_random_uuid(),
  account_id          uuid not null references accounts(id) on delete cascade,
  conversation_id     uuid not null references conversations(id) on delete cascade,
  contact_id          uuid references contacts(id) on delete set null,
  deal_id             uuid references deals(id) on delete set null,
  method_kind         text check (method_kind in ('yape', 'plin')),
  concept             text,
  expected_amount     numeric(12,2),
  amount              numeric(12,2),
  currency            text not null default 'PEN',
  status              text not null default 'awaiting_voucher'
                        check (status in ('awaiting_voucher', 'in_review', 'confirmed',
                                          'not_received', 'cancelled', 'voided')),
  voucher_message_ids uuid[] not null default '{}',
  ai_check            jsonb,
  operation_number    text,
  retry_count         integer not null default 0,
  next_check_at       timestamptz,
  escalated_at        timestamptz,
  methods_sent_at     timestamptz,
  confirmed_by        uuid references auth.users(id) on delete set null,
  confirmed_at        timestamptz,
  decided_at          timestamptz,
  voided_by           uuid,
  voided_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

CREATE INDEX IF NOT EXISTS idx_payments_conversation
  ON payments(conversation_id, created_at desc);

CREATE INDEX IF NOT EXISTS idx_payments_next_check
  ON payments(next_check_at) WHERE next_check_at IS NOT NULL;

-- Un solo cobro abierto por conversación (reclamo atómico del comprobante).
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_open_per_conversation
  ON payments(conversation_id)
  WHERE status IN ('awaiting_voucher', 'in_review');

-- Un mismo número de operación no puede confirmarse dos veces en la cuenta.
CREATE UNIQUE INDEX IF NOT EXISTS payments_confirmed_operation_unique
  ON payments(account_id, operation_number)
  WHERE status = 'confirmed' AND operation_number IS NOT NULL;

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

-- Lectura para miembros. Sin políticas de insert/update/delete: todas las
-- decisiones (confirmar, anular, etc.) pasan por rutas del servidor con
-- service role, que verifican al aprobador. Nada se confirma desde el navegador.
DROP POLICY IF EXISTS payments_select ON payments;
CREATE POLICY payments_select ON payments
  FOR SELECT USING (is_account_member(account_id));

-- updated_at se mantiene solo (misma función que usan las demás tablas).
DROP TRIGGER IF EXISTS set_updated_at ON payment_settings;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON payment_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS set_updated_at ON payment_methods;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON payment_methods
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS set_updated_at ON payments;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON payments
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
    CHECK (type IN ('conversation_assigned', 'deal_stage_moved', 'payment_review'));
END $$;

-- ---- 5. Guarda de redeem_invitation -------------------------------------
-- Extiende la comprobación de datos antes de borrar la cuenta vieja para cubrir
-- payment_settings y payment_methods (configuración real del admin). payments
-- cuelga de conversations (ON DELETE CASCADE, ya verificadas). Resto igual a 095.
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
