CREATE TABLE IF NOT EXISTS social_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  product_id UUID REFERENCES products(id) ON DELETE SET NULL,
  prompt TEXT,
  body TEXT NOT NULL,
  media_path TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE social_posts ENABLE ROW LEVEL SECURITY;
CREATE POLICY social_posts_select ON social_posts FOR SELECT USING (is_account_member(account_id));
CREATE POLICY social_posts_insert ON social_posts FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY social_posts_update ON social_posts FOR UPDATE USING (is_account_member(account_id, 'agent'));
CREATE POLICY social_posts_delete ON social_posts FOR DELETE USING (is_account_member(account_id, 'agent'));
