CREATE TABLE marketplace_tool_grants (
 tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 tool_id TEXT NOT NULL,
 version TEXT NOT NULL,
 granted_at INTEGER NOT NULL,
 PRIMARY KEY(tenant_id,tool_id)
);
CREATE TABLE marketplace_tool_runs (
 id TEXT PRIMARY KEY,
 tenant_id TEXT NOT NULL REFERENCES tenants(id),
 tool_id TEXT NOT NULL,
 version TEXT NOT NULL,
 provider TEXT NOT NULL,
 day INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('started','succeeded','failed','uncertain')),
 created_at INTEGER NOT NULL,
 finished_at INTEGER
);
CREATE INDEX marketplace_tool_runs_budget ON marketplace_tool_runs(provider,day,tenant_id);
CREATE INDEX marketplace_tool_runs_tenant ON marketplace_tool_runs(tenant_id,created_at);
