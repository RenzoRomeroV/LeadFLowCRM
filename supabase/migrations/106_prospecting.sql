-- ============================================================
-- 106_prospecting.sql — Captador de Clientes (prospección automática)
-- Spec: docs/superpowers/specs/2026-12-02-prospeccion-automatica-design.md
--
-- Google Maps → prospects (celulares a WhatsApp, fijos a llamadas) →
-- campañas por goteo desde el número principal. El ritmo y la pausa por
-- calidad viven por cuenta (prospecting_settings): lo que se protege es el
-- número. Solo agrega tablas; no modifica datos existentes.
-- ============================================================

create table if not exists prospect_searches (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  query text not null,
  location text not null,
  pages_fetched integer not null default 0,
  results_count integer not null default 0,
  new_count integer not null default 0,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists idx_prospect_searches_account on prospect_searches(account_id, created_at desc);

create table if not exists prospect_campaigns (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  name text not null,
  template_name text not null,
  template_language text not null,
  offer text not null check (offer in ('web', 'automation')),
  status text not null default 'draft' check (status in ('draft', 'running', 'paused', 'finished')),
  last_sent_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists idx_prospect_campaigns_account on prospect_campaigns(account_id, status);

create table if not exists prospects (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  search_id uuid references prospect_searches(id) on delete set null,
  place_id text not null,
  name text not null,
  category text,
  address text,
  phone_raw text,
  phone_e164 text,
  phone_normalized text,
  phone_kind text not null check (phone_kind in ('mobile', 'landline', 'none')),
  website text,
  rating numeric,
  reviews_count integer,
  google_maps_url text,
  business_status text,
  opening_hours_text text,
  offer text not null check (offer in ('web', 'automation')),
  route text not null check (route in ('whatsapp', 'calls')),
  status text not null default 'new' check (status in ('new', 'approved', 'discarded', 'queued', 'sent', 'replied', 'interested', 'not_interested', 'opted_out', 'failed', 'existing_contact')),
  campaign_id uuid references prospect_campaigns(id) on delete set null,
  sent_at timestamptz,
  whatsapp_message_id text,
  error text,
  contact_id uuid references contacts(id) on delete set null,
  conversation_id uuid references conversations(id) on delete set null,
  responded_at timestamptz,
  call_status text check (call_status in ('pending', 'no_answer', 'interested', 'not_interested', 'call_back')),
  call_notes text,
  call_back_at timestamptz,
  called_by uuid,
  called_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (account_id, place_id)
);
create index if not exists idx_prospects_account_status on prospects(account_id, status);
create index if not exists idx_prospects_account_route on prospects(account_id, route);
create index if not exists idx_prospects_contact on prospects(contact_id, sent_at desc);
create index if not exists idx_prospects_sent on prospects(account_id, sent_at desc);

create table if not exists prospect_opt_outs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  phone_normalized text not null,
  reason text,
  created_at timestamptz not null default now(),
  unique (account_id, phone_normalized)
);

create table if not exists prospecting_settings (
  account_id uuid primary key not null references accounts(id) on delete cascade,
  interval_minutes integer not null default 5 check (interval_minutes between 3 and 60),
  daily_limit integer not null default 30 check (daily_limit between 1 and 200),
  window_start time not null default '09:00',
  window_end time not null default '18:00',
  window_days integer[] not null default '{1,2,3,4,5,6}',
  timezone text not null default 'America/Lima',
  last_sent_at timestamptz,
  last_quality text,
  last_quality_checked_at timestamptz,
  paused_reason text,
  paused_at timestamptz,
  -- Unexplained send errors in a row (the sender pauses at 3).
  consecutive_failures integer not null default 0,
  -- Set by "Reanudar": the rejection rate only counts sends after it.
  rate_check_since timestamptz,
  updated_at timestamptz not null default now()
);

-- ---- RLS ---------------------------------------------------------------
-- Members read; every write goes through the API routes (service role),
-- which enforce roles and the module's rules — no browser write policies.
alter table prospect_searches enable row level security;
alter table prospects enable row level security;
alter table prospect_opt_outs enable row level security;
alter table prospect_campaigns enable row level security;
alter table prospecting_settings enable row level security;

drop policy if exists prospect_searches_select on prospect_searches;
create policy prospect_searches_select on prospect_searches for select using (is_account_member(account_id));

drop policy if exists prospects_select on prospects;
drop policy if exists prospects_update on prospects;
create policy prospects_select on prospects for select using (is_account_member(account_id));

drop policy if exists prospect_opt_outs_select on prospect_opt_outs;
create policy prospect_opt_outs_select on prospect_opt_outs for select using (is_account_member(account_id));

drop policy if exists prospect_campaigns_select on prospect_campaigns;
drop policy if exists prospect_campaigns_insert on prospect_campaigns;
drop policy if exists prospect_campaigns_update on prospect_campaigns;
create policy prospect_campaigns_select on prospect_campaigns for select using (is_account_member(account_id));

drop policy if exists prospecting_settings_select on prospecting_settings;
drop policy if exists prospecting_settings_insert on prospecting_settings;
drop policy if exists prospecting_settings_update on prospecting_settings;
create policy prospecting_settings_select on prospecting_settings for select using (is_account_member(account_id));

-- ---- Reclamo atómico: un turno de envío + un prospecto -----------------
-- Bloquea la fila de ritmo de la cuenta, así dos ejecuciones del cron que
-- coincidan nunca envían dos mensajes dentro de interval_minutes ni el
-- mismo prospecto dos veces.
create or replace function public.claim_prospect_send(p_account_id uuid)
returns table(prospect_id uuid, campaign_id uuid)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  v_settings prospecting_settings%rowtype;
  v_prospect uuid;
  v_campaign uuid;
begin
  select * into v_settings from prospecting_settings s where s.account_id = p_account_id for update;
  if not found or v_settings.paused_reason is not null then
    return;
  end if;
  if v_settings.last_sent_at is not null
     and v_settings.last_sent_at > now() - make_interval(mins => v_settings.interval_minutes) then
    return;
  end if;

  -- One message per phone, ever: an approved prospect whose phone became a
  -- CRM contact (other than through its own send) is no longer a cold lead,
  -- and one whose phone was already contacted through another place (two
  -- branches sharing one mobile) is a duplicate.
  update prospects p set status = 'existing_contact', updated_at = now()
  where p.account_id = p_account_id
    and p.status = 'approved'
    and p.phone_normalized is not null
    and exists (
      select 1 from contacts ct
      where ct.account_id = p.account_id
        and ct.phone_normalized in (p.phone_normalized, substr(p.phone_normalized, 3))
        and (p.contact_id is null or ct.id <> p.contact_id)
    );
  update prospects p set status = 'discarded', error = 'duplicate_phone', updated_at = now()
  where p.account_id = p_account_id
    and p.status = 'approved'
    and p.phone_normalized is not null
    and exists (
      select 1 from prospects o
      where o.account_id = p.account_id
        and o.id <> p.id
        and o.phone_normalized = p.phone_normalized
        and o.status in ('queued', 'sent', 'replied', 'interested', 'not_interested', 'opted_out')
    );

  select p.id, c.id into v_prospect, v_campaign
  from prospects p
  join prospect_campaigns c
    on c.account_id = p.account_id and c.offer = p.offer and c.status = 'running'
  where p.account_id = p_account_id
    and p.status = 'approved'
    and p.route = 'whatsapp'
    and p.phone_kind = 'mobile'
    and not exists (
      select 1 from prospect_opt_outs o
      where o.account_id = p.account_id and o.phone_normalized = p.phone_normalized
    )
  order by c.last_sent_at asc nulls first, p.reviews_count desc nulls last, p.created_at asc
  limit 1
  for update of p skip locked;

  if v_prospect is null then
    return;
  end if;

  update prospects set status = 'queued', campaign_id = v_campaign, updated_at = now() where id = v_prospect;
  update prospecting_settings set last_sent_at = now(), updated_at = now() where account_id = p_account_id;
  update prospect_campaigns set last_sent_at = now() where id = v_campaign;

  prospect_id := v_prospect;
  campaign_id := v_campaign;
  return next;
end;
$$;

revoke all on function public.claim_prospect_send(uuid) from public, anon, authenticated;
grant execute on function public.claim_prospect_send(uuid) to service_role;

-- ---- Guarda de redeem_invitation ---------------------------------------
-- Igual a la definición de 100 más las tablas de prospección.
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
    UNION ALL SELECT 1 FROM prospect_searches WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM prospects WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM prospect_opt_outs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM prospect_campaigns WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM prospecting_settings WHERE account_id = v_old_account_id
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

