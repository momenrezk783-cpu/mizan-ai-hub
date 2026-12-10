CREATE TABLE marketplace_skills (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  installed_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, skill_id)
);
