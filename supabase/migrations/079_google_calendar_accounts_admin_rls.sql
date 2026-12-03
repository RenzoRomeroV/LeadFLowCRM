-- Found in review: 075_google_calendar_accounts.sql copied 061's
-- ORIGINAL (pre-063-fix) social_accounts policy — a single FOR ALL
-- letting ANY account member (viewer/agent) write to the table. 063
-- already fixed this exact gap for social_accounts; google_calendar_accounts
-- needs the same fix, not a copy of the thing 063 replaced. RLS is the
-- real write boundary (the app also uses the anon-key browser client),
-- so without this a viewer/agent could delete the business's Google
-- connection, rewrite its availability (which later feeds the chatbot's
-- bookings), or overwrite the encrypted refresh_token with garbage.
DROP POLICY IF EXISTS "account members manage own google calendar" ON google_calendar_accounts;
CREATE POLICY google_calendar_accounts_select ON google_calendar_accounts FOR SELECT USING (is_account_member(account_id));
CREATE POLICY google_calendar_accounts_insert ON google_calendar_accounts FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY google_calendar_accounts_update ON google_calendar_accounts FOR UPDATE USING (is_account_member(account_id, 'admin'));
CREATE POLICY google_calendar_accounts_delete ON google_calendar_accounts FOR DELETE USING (is_account_member(account_id, 'admin'));
