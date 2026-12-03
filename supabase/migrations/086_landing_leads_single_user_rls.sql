-- ============================================================
-- 086_landing_leads_single_user_rls.sql
--
-- Found in review: 082's RLS policies copied the "any account member"
-- shape used by regular account-scoped tables (appointments, etc.) —
-- wrong for this one. Leads Web is a hard allowlist of exactly one
-- member (accounts.leads_web_user_id), enforced so far only in the API
-- route. Since every member already holds a live, RLS-scoped Supabase
-- session in the browser (src/hooks/use-auth.tsx queries `accounts`
-- directly), the database itself was a second, wide-open read/write
-- path: any viewer could `supabase.from('landing_leads').select('*')`
-- from devtools and read every transcript; any agent+ could insert,
-- update or delete rows directly.
--
-- Fix: SELECT is restricted to the one designated user. INSERT/UPDATE/
-- DELETE get NO policy at all — only the service-role client (used
-- exclusively by the public capture endpoint) writes to this table,
-- and the service role bypasses RLS entirely regardless of policies.
-- ============================================================

DROP POLICY IF EXISTS landing_leads_select ON landing_leads;
DROP POLICY IF EXISTS landing_leads_insert ON landing_leads;
DROP POLICY IF EXISTS landing_leads_update ON landing_leads;
DROP POLICY IF EXISTS landing_leads_delete ON landing_leads;

CREATE POLICY landing_leads_select ON landing_leads FOR SELECT USING (
  is_account_member(account_id)
  AND auth.uid() = (SELECT a.leads_web_user_id FROM accounts a WHERE a.id = landing_leads.account_id)
);
