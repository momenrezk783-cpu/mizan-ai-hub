-- Website Intelligence: tenant-scoped scans, findings, artifacts and sanitized evidence.
--
-- Isolation invariant (see docs/01-tenancy-and-data-model.md): every table below carries
-- tenant_id and every index leads with it. tenant_id is bound from a verified key or session,
-- never read from request input.

CREATE TABLE website_scans (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  target       TEXT NOT NULL,
  origin       TEXT NOT NULL,
  state        TEXT NOT NULL DEFAULT 'running'
               CHECK (state IN ('running','done','failed')),
  overall_state TEXT,
  overall_score INTEGER CHECK (overall_score BETWEEN 0 AND 100),
  browser_verification TEXT NOT NULL DEFAULT 'unavailable',
  result       TEXT,
  error        TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at  TEXT
);
CREATE INDEX website_scans_tenant ON website_scans (tenant_id, created_at DESC);

-- One row per finding. source is the URL the evidence came from; state is one of the
-- capability-state vocabulary in src/website-intelligence/contracts.js.
CREATE TABLE website_findings (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  scan_id      TEXT NOT NULL REFERENCES website_scans(id) ON DELETE CASCADE,
  capability   TEXT NOT NULL,
  state        TEXT NOT NULL,
  severity     TEXT NOT NULL,
  confidence   TEXT NOT NULL,
  source       TEXT NOT NULL,
  evidence     TEXT NOT NULL,
  detail       TEXT NOT NULL DEFAULT '',
  static_only  INTEGER NOT NULL DEFAULT 0 CHECK (static_only IN (0,1)),
  observed_at  TEXT NOT NULL
);
CREATE INDEX website_findings_tenant_scan ON website_findings (tenant_id, scan_id);

-- Generated artifacts are stored with their validation result, so an invalid one can never be
-- presented as ready.
CREATE TABLE website_artifacts (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  scan_id      TEXT NOT NULL REFERENCES website_scans(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,
  path         TEXT NOT NULL,
  media_type   TEXT NOT NULL,
  content      TEXT NOT NULL,
  valid        INTEGER NOT NULL CHECK (valid IN (0,1)),
  problems     TEXT NOT NULL DEFAULT '[]',
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX website_artifacts_tenant_scan ON website_artifacts (tenant_id, scan_id);

-- Glass Box evidence: sanitized, append-only records of what a scan actually did. No prompts,
-- no credentials, no response bodies beyond short evidence excerpts already in findings.
CREATE TABLE website_evidence (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  scan_id      TEXT NOT NULL REFERENCES website_scans(id) ON DELETE CASCADE,
  event        TEXT NOT NULL,
  payload      TEXT NOT NULL DEFAULT '{}',
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX website_evidence_tenant_scan ON website_evidence (tenant_id, scan_id, id);
