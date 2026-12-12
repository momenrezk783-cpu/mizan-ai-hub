-- Customer data sovereignty and operator-blind privacy.
--
-- These tables hold metadata only. Customer content, prompts, tool arguments, tool results,
-- OAuth tokens and provider credentials have no column here and must never be added.
-- Every tenant-scoped table leads its index with tenant_id.

-- Glass Box: verifiable operational accountability without private content.
CREATE TABLE glassbox_events (
  id                    TEXT PRIMARY KEY,
  tenant_id             TEXT REFERENCES tenants(id) ON DELETE CASCADE,
  event                 TEXT NOT NULL,
  actor_type            TEXT NOT NULL CHECK (actor_type IN ('customer','operator','system')),
  actor_ref             TEXT,
  skill_id              TEXT,
  tool_id               TEXT,
  provider              TEXT,
  connected_account_ref TEXT,
  permission_scope      TEXT,
  resource_ref          TEXT,
  status                TEXT NOT NULL CHECK (status IN ('started','succeeded','failed','denied','revoked','uncertain')),
  error_code            TEXT,
  resource_units        INTEGER CHECK (resource_units IS NULL OR resource_units >= 0),
  evidence_hash         TEXT,
  created_at            INTEGER NOT NULL
);
CREATE INDEX glassbox_events_tenant ON glassbox_events (tenant_id, created_at);
CREATE INDEX glassbox_events_created ON glassbox_events (created_at);

-- Support access is granted by the customer, scoped, time-limited and revocable.
-- Content scopes (prompts, files, arguments, results, credentials) are rejected in code.
CREATE TABLE support_access_grants (
  id            TEXT PRIMARY KEY,
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  granted_by    TEXT NOT NULL,
  operator_ref  TEXT NOT NULL,
  scope         TEXT NOT NULL,
  reason        TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  revoked_at    INTEGER,
  last_used_at  INTEGER
);
CREATE INDEX support_access_tenant ON support_access_grants (tenant_id, expires_at);
CREATE INDEX support_access_expiry ON support_access_grants (expires_at);
CREATE INDEX IF NOT EXISTS marketplace_tool_runs_created ON marketplace_tool_runs (created_at);

-- Per-tenant deployment choice. BYOC and customer key custody stay unavailable until
-- commercial terms are approved; the flags are enforced in src/sovereignty/deployment.js.
CREATE TABLE tenant_deployment_profiles (
  tenant_id    TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  mode         TEXT NOT NULL CHECK (mode IN ('mizan-managed','byoc','customer-managed-keys','customer-hosted')),
  provider     TEXT NOT NULL,
  region       TEXT,
  key_custody  TEXT NOT NULL CHECK (key_custody IN ('provider-managed','customer-managed','customer-hosted')),
  updated_at   INTEGER NOT NULL
);
