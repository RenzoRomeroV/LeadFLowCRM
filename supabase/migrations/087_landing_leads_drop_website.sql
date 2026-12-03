-- ============================================================
-- 087_landing_leads_drop_website.sql
--
-- Found in review: the real landing-page contract (old LeadFlow
-- backend + the actual Koda/Solmit/AI-Native client code) uses
-- `website` as the HONEYPOT field, not as legitimate lead data — a
-- hidden input real visitors never fill. 082 modeled it as a data
-- column by mistake. A non-empty `website` now short-circuits the
-- capture endpoint before any row is ever written, so this column
-- would always be empty for every real lead — dead schema.
-- ============================================================

ALTER TABLE landing_leads DROP COLUMN IF EXISTS website;
