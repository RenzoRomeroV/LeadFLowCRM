-- ============================================================
-- 103_site_tracking
--
-- Tracking Solmit — Etapa 2: registro propio por visitante de
-- solmitsac.net (spec 2026-11-30-tracking-solmit-etapa2-design.md).
--
-- La web envia lotes de eventos a POST /api/public/site-events; el
-- servidor los guarda aqui con la service-role key. Ninguna tabla tiene
-- politicas para el navegador: RLS activado y ninguna politica, asi que
-- solo el servidor (service role) lee y escribe. El modulo los muestra
-- por su propia API, con el mismo candado que Leads Web.
--
--   site_visitors  — un visitante (visitor_id persistente del navegador).
--   site_sessions  — una visita (session_id; nueva tras 30 min sin actividad).
--   site_events    — paginas vistas, clics, bot, lead, salida (90 dias).
--   site_ip_geo    — cache de geolocalizacion por IP (ipinfo.io, 30 dias).
--   landing_leads.visitor_id / session_id — une el lead del bot con su recorrido.
--
-- Funciones (solo service role):
--   site_track_ingest   — guarda un lote de forma atomica (contadores sin carreras).
--   site_tracking_stats — KPIs del rango (visitantes unicos, sesiones, duracion, bot).
--   site_tracking_purge — borra eventos/sesiones viejos por lotes (cron diario).
--
-- Idempotente.
-- ============================================================

CREATE TABLE IF NOT EXISTS site_visitors (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sessions_count INTEGER NOT NULL DEFAULT 0,
  lead_id UUID REFERENCES landing_leads(id) ON DELETE SET NULL,
  name TEXT
);

CREATE INDEX IF NOT EXISTS idx_site_visitors_account_last_seen
  ON site_visitors(account_id, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS site_sessions (
  id UUID PRIMARY KEY,
  visitor_id UUID NOT NULL REFERENCES site_visitors(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL,
  duration_s INTEGER NOT NULL DEFAULT 0,
  active_s INTEGER NOT NULL DEFAULT 0,
  ip TEXT,
  ip_source TEXT CHECK (ip_source IN ('server', 'client')),
  city TEXT,
  region TEXT,
  country TEXT,
  device TEXT,
  browser TEXT,
  os TEXT,
  referrer TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  landing_path TEXT,
  pages_count INTEGER NOT NULL DEFAULT 0,
  clicks_count INTEGER NOT NULL DEFAULT 0,
  chat_opened BOOLEAN NOT NULL DEFAULT FALSE,
  lead_id UUID REFERENCES landing_leads(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_site_sessions_account_started
  ON site_sessions(account_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_sessions_account_last_seen
  ON site_sessions(account_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_site_sessions_visitor
  ON site_sessions(visitor_id);
CREATE INDEX IF NOT EXISTS idx_site_sessions_last_seen
  ON site_sessions(last_seen_at);

CREATE TABLE IF NOT EXISTS site_events (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES site_sessions(id) ON DELETE CASCADE,
  visitor_id UUID NOT NULL REFERENCES site_visitors(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  ts TIMESTAMPTZ NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('page_view', 'click', 'chat_open', 'heartbeat', 'leave', 'lead')),
  path TEXT,
  title TEXT,
  link_text TEXT,
  link_section TEXT,
  link_url TEXT,
  link_type TEXT
);

CREATE INDEX IF NOT EXISTS idx_site_events_account_ts
  ON site_events(account_id, ts DESC);
CREATE INDEX IF NOT EXISTS idx_site_events_session
  ON site_events(session_id);
CREATE INDEX IF NOT EXISTS idx_site_events_ts
  ON site_events(ts);

CREATE TABLE IF NOT EXISTS site_ip_geo (
  ip TEXT PRIMARY KEY,
  city TEXT,
  region TEXT,
  country TEXT,
  looked_up_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE landing_leads ADD COLUMN IF NOT EXISTS visitor_id UUID;
ALTER TABLE landing_leads ADD COLUMN IF NOT EXISTS session_id UUID;

CREATE INDEX IF NOT EXISTS idx_landing_leads_visitor
  ON landing_leads(visitor_id) WHERE visitor_id IS NOT NULL;

ALTER TABLE site_visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_ip_geo ENABLE ROW LEVEL SECURITY;
-- Sin politicas para usuarios autenticados ni anonimos: todo acceso es
-- del servidor con la service-role key (mismo patron que
-- automation_timeout_runs, 102).

-- ------------------------------------------------------------
-- site_track_ingest: un lote de la web, atomico.
--
-- p_meta: { ip, ip_source, device, browser, os, referrer, utm_source,
--           utm_medium, utm_campaign, landing_path } (lo ya validado).
-- p_events: [{ ts, type, path, title, link_text, link_section,
--              link_url, link_type }] (sin heartbeats).
--
-- Una sesion pertenece a un solo visitante: si el session_id ya existe
-- con otro visitor_id no se toca nada y devuelve ok=false.
-- Devuelve { ok, new_session, ip, needs_geo }.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION site_track_ingest(
  p_account_id UUID,
  p_visitor_id UUID,
  p_session_id UUID,
  p_first_ts TIMESTAMPTZ,
  p_last_ts TIMESTAMPTZ,
  p_pages INTEGER,
  p_clicks INTEGER,
  p_chat BOOLEAN,
  p_active_s INTEGER,
  p_meta JSONB,
  p_events JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_inserted BOOLEAN;
  v_ip TEXT;
  v_city TEXT;
  v_country TEXT;
BEGIN
  INSERT INTO site_visitors (id, account_id, first_seen_at, last_seen_at, sessions_count)
  VALUES (p_visitor_id, p_account_id, p_first_ts, p_last_ts, 0)
  ON CONFLICT (id) DO UPDATE
    SET last_seen_at = GREATEST(site_visitors.last_seen_at, EXCLUDED.last_seen_at),
        first_seen_at = LEAST(site_visitors.first_seen_at, EXCLUDED.first_seen_at);

  INSERT INTO site_sessions AS s (
    id, visitor_id, account_id, started_at, last_seen_at, duration_s, active_s,
    ip, ip_source, device, browser, os, referrer, utm_source, utm_medium, utm_campaign,
    landing_path, pages_count, clicks_count, chat_opened
  ) VALUES (
    p_session_id, p_visitor_id, p_account_id, p_first_ts, p_last_ts,
    GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (p_last_ts - p_first_ts))))::INTEGER,
    GREATEST(0, p_active_s),
    p_meta->>'ip', p_meta->>'ip_source', p_meta->>'device', p_meta->>'browser', p_meta->>'os',
    p_meta->>'referrer', p_meta->>'utm_source', p_meta->>'utm_medium', p_meta->>'utm_campaign',
    p_meta->>'landing_path', GREATEST(0, p_pages), GREATEST(0, p_clicks), COALESCE(p_chat, FALSE)
  )
  ON CONFLICT (id) DO UPDATE SET
    started_at = LEAST(s.started_at, EXCLUDED.started_at),
    last_seen_at = GREATEST(s.last_seen_at, EXCLUDED.last_seen_at),
    duration_s = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (
      GREATEST(s.last_seen_at, EXCLUDED.last_seen_at) - LEAST(s.started_at, EXCLUDED.started_at)
    ))))::INTEGER,
    active_s = s.active_s + EXCLUDED.active_s,
    pages_count = s.pages_count + EXCLUDED.pages_count,
    clicks_count = s.clicks_count + EXCLUDED.clicks_count,
    chat_opened = s.chat_opened OR EXCLUDED.chat_opened,
    ip_source = CASE WHEN s.ip IS NULL THEN EXCLUDED.ip_source ELSE s.ip_source END,
    ip = COALESCE(s.ip, EXCLUDED.ip),
    device = COALESCE(s.device, EXCLUDED.device),
    browser = COALESCE(s.browser, EXCLUDED.browser),
    os = COALESCE(s.os, EXCLUDED.os),
    referrer = COALESCE(s.referrer, EXCLUDED.referrer),
    utm_source = COALESCE(s.utm_source, EXCLUDED.utm_source),
    utm_medium = COALESCE(s.utm_medium, EXCLUDED.utm_medium),
    utm_campaign = COALESCE(s.utm_campaign, EXCLUDED.utm_campaign),
    landing_path = COALESCE(s.landing_path, EXCLUDED.landing_path)
  WHERE s.visitor_id = EXCLUDED.visitor_id AND s.account_id = EXCLUDED.account_id
  RETURNING (s.xmax = 0), s.ip, s.city, s.country INTO v_inserted, v_ip, v_city, v_country;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE);
  END IF;

  IF v_inserted THEN
    UPDATE site_visitors SET sessions_count = sessions_count + 1 WHERE id = p_visitor_id;
  END IF;

  INSERT INTO site_events (
    session_id, visitor_id, account_id, ts, type, path, title,
    link_text, link_section, link_url, link_type
  )
  SELECT p_session_id, p_visitor_id, p_account_id, (e->>'ts')::TIMESTAMPTZ, e->>'type',
         e->>'path', e->>'title', e->>'link_text', e->>'link_section', e->>'link_url', e->>'link_type'
  FROM jsonb_array_elements(COALESCE(p_events, '[]'::JSONB)) AS e;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'new_session', v_inserted,
    'ip', v_ip,
    'needs_geo', v_ip IS NOT NULL AND v_city IS NULL AND v_country IS NULL
  );
END;
$$;

-- ------------------------------------------------------------
-- site_tracking_stats: KPIs de las sesiones que empezaron en [p_from, p_to).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION site_tracking_stats(
  p_account_id UUID,
  p_from TIMESTAMPTZ,
  p_to TIMESTAMPTZ
) RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'sessions', COUNT(*),
    'visitors', COUNT(DISTINCT visitor_id),
    'avg_duration_s', COALESCE(ROUND(AVG(duration_s)), 0),
    'chat_visitors', COUNT(DISTINCT visitor_id) FILTER (WHERE chat_opened)
  )
  FROM site_sessions
  WHERE account_id = p_account_id
    AND started_at >= p_from
    AND started_at < p_to;
$$;

-- ------------------------------------------------------------
-- site_tracking_purge: retencion de 90 dias, por lotes (lo llama el cron).
-- site_visitors se conserva.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION site_tracking_purge(
  p_before TIMESTAMPTZ,
  p_limit INTEGER DEFAULT 5000
) RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 5000), 1), 50000);
  v_events INTEGER;
  v_sessions INTEGER;
BEGIN
  DELETE FROM site_events
  WHERE id IN (SELECT id FROM site_events WHERE ts < p_before ORDER BY ts LIMIT v_limit);
  GET DIAGNOSTICS v_events = ROW_COUNT;

  DELETE FROM site_sessions
  WHERE id IN (SELECT id FROM site_sessions WHERE last_seen_at < p_before ORDER BY last_seen_at LIMIT v_limit);
  GET DIAGNOSTICS v_sessions = ROW_COUNT;

  RETURN jsonb_build_object('events', v_events, 'sessions', v_sessions);
END;
$$;

REVOKE ALL ON FUNCTION site_track_ingest(UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, INTEGER, BOOLEAN, INTEGER, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION site_tracking_stats(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION site_tracking_purge(TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION site_track_ingest(UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, INTEGER, BOOLEAN, INTEGER, JSONB, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION site_tracking_stats(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION site_tracking_purge(TIMESTAMPTZ, INTEGER) TO service_role;
