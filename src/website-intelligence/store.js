// Persistence for Website Intelligence. Every statement is tenant-scoped and the tenant id
// comes from a verified identity, never from request input.

import { nowIso } from "../lib/store.js";

const id = (prefix) => prefix + crypto.randomUUID().replaceAll("-", "");

export async function createScan(db, { tenantId, target, origin }) {
  const scanId = id("wsi_");
  await db.prepare(`INSERT INTO website_scans (id, tenant_id, target, origin) VALUES (?, ?, ?, ?)`)
    .bind(scanId, tenantId, target, origin).run();
  return scanId;
}

export async function finishScan(db, { tenantId, scanId, readiness, result, state = "done", error = null }) {
  await db.prepare(`UPDATE website_scans SET state = ?, overall_state = ?, overall_score = ?,
    browser_verification = ?, result = ?, error = ?, finished_at = ?
    WHERE id = ? AND tenant_id = ?`)
    .bind(state, readiness?.overall_state ?? null, readiness?.overall_score ?? null,
      result?.browser_verification ?? "unavailable", result ? JSON.stringify(result) : null,
      error ? String(error).slice(0, 500) : null, nowIso(), scanId, tenantId).run();
}

export async function getScan(db, tenantId, scanId) {
  return db.prepare(`SELECT id, tenant_id, target, origin, state, overall_state, overall_score,
    browser_verification, result, error, created_at, finished_at
    FROM website_scans WHERE id = ? AND tenant_id = ? LIMIT 1`).bind(scanId, tenantId).first();
}

export async function listScans(db, tenantId, limit = 25) {
  const { results } = await db.prepare(`SELECT id, target, origin, state, overall_state, overall_score,
    browser_verification, created_at, finished_at FROM website_scans
    WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?`).bind(tenantId, limit).all();
  return results ?? [];
}

/** The last completed scan of the same origin, for comparison between runs. */
export async function previousScan(db, tenantId, origin, excludeId) {
  return db.prepare(`SELECT id, overall_state, overall_score, finished_at FROM website_scans
    WHERE tenant_id = ? AND origin = ? AND state = 'done' AND id <> ?
    ORDER BY finished_at DESC LIMIT 1`).bind(tenantId, origin, excludeId).first();
}

export async function replaceFindings(db, { tenantId, scanId, findings }) {
  const statements = [db.prepare(`DELETE FROM website_findings WHERE scan_id = ? AND tenant_id = ?`).bind(scanId, tenantId)];
  for (const entry of findings) {
    statements.push(db.prepare(`INSERT INTO website_findings
      (id, tenant_id, scan_id, capability, state, severity, confidence, source, evidence, detail, static_only, observed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id("wsf_"), tenantId, scanId, entry.capability, entry.state, entry.severity, entry.confidence,
        entry.source, entry.evidence, entry.detail, entry.static_only ? 1 : 0, entry.observed_at));
  }
  await db.batch(statements);
}

export async function findingsForScan(db, tenantId, scanId) {
  const { results } = await db.prepare(`SELECT capability, state, severity, confidence, source, evidence,
    detail, static_only, observed_at FROM website_findings WHERE tenant_id = ? AND scan_id = ?
    ORDER BY state DESC, severity, capability`).bind(tenantId, scanId).all();
  return results ?? [];
}

export async function replaceArtifacts(db, { tenantId, scanId, artifacts }) {
  const statements = [db.prepare(`DELETE FROM website_artifacts WHERE scan_id = ? AND tenant_id = ?`).bind(scanId, tenantId)];
  for (const artifact of artifacts) {
    statements.push(db.prepare(`INSERT INTO website_artifacts
      (id, tenant_id, scan_id, kind, path, media_type, content, valid, problems)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id("wsa_"), tenantId, scanId, artifact.id, artifact.path, artifact.media_type,
        artifact.content, artifact.valid ? 1 : 0, JSON.stringify(artifact.problems)));
  }
  await db.batch(statements);
}

export async function artifactsForScan(db, tenantId, scanId) {
  const { results } = await db.prepare(`SELECT kind, path, media_type, content, valid, problems
    FROM website_artifacts WHERE tenant_id = ? AND scan_id = ? ORDER BY kind`).bind(tenantId, scanId).all();
  return (results ?? []).map((row) => ({ ...row, valid: row.valid === 1, problems: JSON.parse(row.problems || "[]") }));
}

/**
 * Glass Box: records one sanitized event. The payload is filtered to plain data (no functions,
 * no response bodies) and capped, so internal state cannot leak into evidence.
 */
export async function recordEvidence(db, { tenantId, scanId, event, payload = {} }) {
  const safe = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value === null || ["string", "number", "boolean"].includes(typeof value)) safe[key] = typeof value === "string" ? value.slice(0, 300) : value;
    else if (Array.isArray(value)) safe[key] = value.slice(0, 50).map((entry) => (typeof entry === "string" ? entry.slice(0, 300) : entry));
  }
  await db.prepare(`INSERT INTO website_evidence (tenant_id, scan_id, event, payload) VALUES (?, ?, ?, ?)`)
    .bind(tenantId, scanId, event, JSON.stringify(safe)).run();
}

export async function evidenceForScan(db, tenantId, scanId, limit = 200) {
  const { results } = await db.prepare(`SELECT event, payload, created_at FROM website_evidence
    WHERE tenant_id = ? AND scan_id = ? ORDER BY id LIMIT ?`).bind(tenantId, scanId, limit).all();
  return (results ?? []).map((row) => ({ event: row.event, payload: JSON.parse(row.payload), at: row.created_at }));
}

export async function countScansThisPeriod(db, tenantId, period) {
  const row = await db.prepare(`SELECT COUNT(*) AS total FROM website_scans
    WHERE tenant_id = ? AND substr(created_at, 1, 7) = ?`).bind(tenantId, period).first();
  return row?.total ?? 0;
}
