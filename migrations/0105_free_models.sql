-- Free model usage, kept fully separate from paid balances, credit wallets and usage events.
-- One row per tenant/user/day; quotas are enforced against these counters by the free gateway.
CREATE TABLE free_usage (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, user_id, day)
);
CREATE INDEX free_usage_tenant_day ON free_usage (tenant_id, day);
