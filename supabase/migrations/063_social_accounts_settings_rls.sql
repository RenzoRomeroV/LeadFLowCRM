-- Found in final review: 061's policy let ANY account member (viewer/agent)
-- write to social_accounts, weaker than every other settings-class table
-- (whatsapp_config, message_templates, ai_configs, webhook_endpoints), which
-- all restrict INSERT/UPDATE/DELETE to admins via is_account_member(..., 'admin').
-- RLS is the real write boundary here (the app also uses the anon-key browser
-- client), so this closes a real gap: a viewer/agent could otherwise delete
-- or overwrite the account's Facebook/Instagram connection directly.
DROP POLICY IF EXISTS "account members manage own social accounts" ON social_accounts;
CREATE POLICY social_accounts_select ON social_accounts FOR SELECT USING (is_account_member(account_id));
CREATE POLICY social_accounts_insert ON social_accounts FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY social_accounts_update ON social_accounts FOR UPDATE USING (is_account_member(account_id, 'admin'));
CREATE POLICY social_accounts_delete ON social_accounts FOR DELETE USING (is_account_member(account_id, 'admin'));
