-- Agent settlement seed: minimal double-signed netting statements (A2A netting proposal).
--
-- A statement is a deterministic summary over existing glassbox_events receipts for a pair
-- of agent identities in a period. The line data itself stays in glassbox_events — this
-- table stores only the netting result and the hash that pins it to those lines, so the
-- statement can always be re-derived and audited. No dispute machine, no external rails,
-- no credit limits: those are deferred by design in this seed.

CREATE TABLE settlement_statements (
  id             TEXT PRIMARY KEY,
  agent_a        TEXT NOT NULL,
  agent_b        TEXT NOT NULL,
  period_start   INTEGER NOT NULL,
  period_end     INTEGER NOT NULL,
  statement_hash TEXT NOT NULL,
  signatures     TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(signatures)),
  line_count     INTEGER NOT NULL CHECK (line_count >= 0),
  total_units    INTEGER NOT NULL CHECK (total_units >= 0),
  created_at     INTEGER NOT NULL,
  UNIQUE (agent_a, agent_b, period_start, period_end)
);
CREATE INDEX settlement_statements_agent_a ON settlement_statements (agent_a, created_at);
CREATE INDEX settlement_statements_agent_b ON settlement_statements (agent_b, created_at);
