-- ============================================================
-- 107_prospecting_jobs_geo.sql — Captador de Clientes, fase 2
-- Spec: docs/superpowers/specs/2026-12-02-prospeccion-automatica-design.md §9
--
-- * Cada prospecto guarda el rubro y el distrito (ubigeo) con que se lo
--   encontró y su ubicación de Google (mapa por distrito en Resultados).
-- * Una búsqueda pasa a ser un trabajo reanudable (varios rubros × varios
--   distritos): lo procesan la propia petición y el cron, con bloqueo.
-- Solo agrega columnas; las búsquedas existentes quedan como 'done'.
-- ============================================================

alter table prospects add column if not exists rubro text;
alter table prospects add column if not exists ubigeo text;
alter table prospects add column if not exists district text;
alter table prospects add column if not exists lat double precision;
alter table prospects add column if not exists lng double precision;
create index if not exists idx_prospects_account_ubigeo on prospects (account_id, ubigeo);

alter table prospect_searches add column if not exists status text not null default 'done';
alter table prospect_searches drop constraint if exists prospect_searches_status_check;
alter table prospect_searches add constraint prospect_searches_status_check
  check (status in ('queued', 'running', 'done', 'capped', 'failed'));
alter table prospect_searches add column if not exists combos jsonb not null default '[]';
alter table prospect_searches add column if not exists next_index integer not null default 0;
alter table prospect_searches add column if not exists found_count integer not null default 0;
alter table prospect_searches add column if not exists new_whatsapp integer not null default 0;
alter table prospect_searches add column if not exists new_calls integer not null default 0;
alter table prospect_searches add column if not exists existing_contacts integer not null default 0;
alter table prospect_searches add column if not exists opted_out integer not null default 0;
alter table prospect_searches add column if not exists duplicates integer not null default 0;
alter table prospect_searches add column if not exists error text;
alter table prospect_searches add column if not exists locked_until timestamptz;
alter table prospect_searches add column if not exists finished_at timestamptz;
create index if not exists idx_prospect_searches_pending on prospect_searches (status) where status in ('queued', 'running');
