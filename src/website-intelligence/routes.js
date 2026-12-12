// Account routes for Website Intelligence: submit, list, and read one scan.
//
// Authentication is the verified customer session, exactly as for the rest of /v1/account.
// tenant isolation comes from the session, never from the body.

import { fail, json, requireString } from "../lib/http.js";
import { bodyJson, rate } from "../commercial/shared.js";
import * as store from "./store.js";
import { runScan } from "./run.js";

export async function websiteIntelligenceAccount({ env, account, request }, method, suffix = []) {
  const tenantId = account.id;
  const db = env.DB;

  if (method === "GET" && suffix.length === 0) {
    return json({ scans: await store.listScans(db, tenantId) }, { headers: { "cache-control": "no-store" } });
  }

  if (method === "POST" && suffix.length === 0) {
    await rate(db, "wsi:" + tenantId, 6, 60);
    const body = await bodyJson(request, 4096);
    const target = requireString(body, "url", { maxLength: 2048 });
    const result = await runScan({ env, tenantId, target });
    return json({ id: result.id, readiness: result.readiness }, { status: 201, headers: { "cache-control": "no-store" } });
  }

  if (method === "GET" && suffix.length === 1) {
    const scanId = suffix[0];
    if (!/^wsi_[a-f0-9]{32}$/.test(scanId)) throw fail(404, "scan_not_found", "Scan not found.");
    const row = await store.getScan(db, tenantId, scanId);
    if (!row) throw fail(404, "scan_not_found", "Scan not found.");
    const [findings, artifacts, evidence] = await Promise.all([
      store.findingsForScan(db, tenantId, scanId),
      store.artifactsForScan(db, tenantId, scanId),
      store.evidenceForScan(db, tenantId, scanId),
    ]);
    const previous = row.state === "done" ? await store.previousScan(db, tenantId, row.origin, scanId) : null;
    return json({
      scan: {
        id: row.id, target: row.target, origin: row.origin, state: row.state,
        overall_state: row.overall_state, overall_score: row.overall_score,
        browser_verification: row.browser_verification, created_at: row.created_at, finished_at: row.finished_at,
        error: row.error, previous: previous ? { id: previous.id, overall_state: previous.overall_state, overall_score: previous.overall_score } : null,
      },
      result: row.result ? JSON.parse(row.result) : null,
      findings,
      artifacts,
      evidence,
    }, { headers: { "cache-control": "no-store" } });
  }

  throw fail(404, "not_found", "No such Website Intelligence route.");
}

export { runScan };
