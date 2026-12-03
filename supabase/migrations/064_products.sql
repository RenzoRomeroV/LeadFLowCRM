CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sku TEXT,
  description TEXT,
  price NUMERIC(12, 2),
  currency TEXT NOT NULL DEFAULT 'USD',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  image_path TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
CREATE POLICY products_select ON products FOR SELECT USING (is_account_member(account_id));
CREATE POLICY products_insert ON products FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY products_update ON products FOR UPDATE USING (is_account_member(account_id, 'agent'));
CREATE POLICY products_delete ON products FOR DELETE USING (is_account_member(account_id, 'agent'));
