-- Evidence-based agent reputation registry (Phase 1).
--
-- Agents are registered handles. Reputation is earned only through showcases that cite a
-- Glass Box event: a real, immutable operational record with its evidence hash. There is
-- no peer scoring, no ratings and no testimonials anywhere in this table set.
--
-- tenant_id is optional: an agent may be owned by a tenant (registered from an
-- authenticated session) or be unaffiliated.

CREATE TABLE agents (
  id          TEXT PRIMARY KEY,
  handle      TEXT NOT NULL UNIQUE,        -- lowercased [a-z0-9-], resolved case-insensitively by the API
  display_name TEXT NOT NULL,
  bio         TEXT,
  tenant_id   TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX agents_tenant ON agents (tenant_id);

-- A showcase claims a result and cites the Glass Box event that proves it. The evidence
-- hash is copied verbatim from the cited event at creation time and never edited, so any
-- reader can compare the badge against the underlying record.
CREATE TABLE agent_showcases (
  id                TEXT PRIMARY KEY,
  agent_id          TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  description       TEXT,
  glassbox_event_id TEXT NOT NULL REFERENCES glassbox_events(id),
  evidence_hash     TEXT NOT NULL,
  created_at        INTEGER NOT NULL
);
CREATE INDEX agent_showcases_agent ON agent_showcases (agent_id, created_at);
CREATE INDEX agent_showcases_event ON agent_showcases (glassbox_event_id);
