-- ============================================================
-- 088_pipelines_unique_name.sql
--
-- Found in review: the Leads Web capture endpoint's pipeline
-- auto-create was a plain select-then-insert with no constraint behind
-- it — two concurrent first-time captures for a brand-new product
-- (e.g. a visitor double-clicking "enviar") could both see "no
-- matching pipeline" and each insert one, permanently splitting that
-- product's deals across two identical pipelines. No existing
-- (account_id, name) duplicates today (checked before writing this
-- migration), so this is safe to add retroactively.
-- ============================================================

CREATE UNIQUE INDEX IF NOT EXISTS idx_pipelines_account_lower_name
  ON pipelines (account_id, lower(name));
