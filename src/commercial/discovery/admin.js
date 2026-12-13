// Operator actions and public views for free-provider discovery.
//
// Operators decide what customers may see; synchronization only supplies upstream facts.
// A provider is customer-visible only when it is validated, approved and enabled - all
// three - so imported data can never publish itself.

import { fail } from "../../lib/http.js";
import { now } from "../shared.js";

const CUSTOMER_GROUPS = Object.freeze(["free_api", "free_website_only", "trial_credits", "promo"]);

function providerView(row) {
  return {
    name: row.name,
    free_access_type: row.free_access_type,
    connection_method: row.connection_method,
    website: row.website,
    signup_url: row.signup_url,
    docs_url: row.docs_url,
    models: row.model_count ?? 0,
    // Evidence is shown, verification is only claimed when an operator or check established it.
    verification: row.verification,
    verified_at: row.verified_at,
    upstream_verified: row.upstream_verified,
    upstream_verified_method: row.upstream_verified_method,
    evidence_urls: JSON.parse(row.evidence_urls || "[]"),
    retention_policy: row.retention_policy,
    training_policy: row.training_policy,
  };
}

/** Public, tenant-independent catalog. Only validated + approved + enabled providers appear. */
export async function publicFreeProviders(db, { freeAccessType = null } = {}) {
  const rows = await db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM free_provider_models m WHERE m.provider_id = p.id) AS model_count
    FROM free_providers p
    WHERE p.verification = 'validated' AND p.mizan_approved = 1 AND p.mizan_enabled = 1
      AND p.free_access_type IS NOT NULL
      ${freeAccessType ? "AND p.free_access_type = ?" : ""}
    ORDER BY p.name LIMIT 500`).bind(...(freeAccessType ? [freeAccessType] : [])).all();
  const groups = Object.fromEntries(CUSTOMER_GROUPS.map((group) => [group, []]));
  for (const row of rows.results) groups[row.free_access_type]?.push(providerView(row));
  return {
    groups,
    note: "Website-only providers are listed for discovery only; Mizan does not provide inference for them.",
  };
}

/** Admin listing: everything, including pending review and disabled entries. */
export async function adminFreeSources(db) {
  const sources = await db.prepare("SELECT * FROM free_provider_sources ORDER BY id").all();
  const providers = await db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM free_provider_models m WHERE m.provider_id = p.id) AS model_count
    FROM free_providers p ORDER BY p.verification, p.name LIMIT 500`).all();
  const pending = (providers.results ?? []).filter((row) => row.verification === "pending_review").length;
  const unavailable = (providers.results ?? []).filter((row) => row.upstream_status && row.upstream_status !== "active").length;
  return {
    sources: sources.results ?? [],
    providers: (providers.results ?? []).map((row) => ({
      id: row.id, name: row.name, source_id: row.source_id,
      free_access_type: row.free_access_type, connection_method: row.connection_method,
      verification: row.verification, enabled: Boolean(row.mizan_enabled), approved: Boolean(row.mizan_approved),
      upstream_status: row.upstream_status, upstream_verified: row.upstream_verified,
      last_seen_at: row.last_seen_at, changed_at: row.changed_at,
    })),
    summary: { pending, unavailable, total: providers.results?.length ?? 0 },
  };
}

/**
 * Records an operator decision. `action` is one of enable, disable, approve, reject, note.
 * Every decision is audited and is never overwritten by a later synchronization.
 */
export async function decideFreeProvider(db, providerId, { action, note = null, actor = "operator" } = {}) {
  const row = await db.prepare("SELECT id FROM free_providers WHERE id = ?").bind(providerId).first();
  if (!row) throw fail(404, "provider_not_found", "No such free provider.");
  const updates = {
    enable: "mizan_enabled = 1",
    disable: "mizan_enabled = 0",
    approve: "mizan_approved = 1, verification = 'validated', verified_at = ?",
    reject: "mizan_approved = 0, mizan_enabled = 0, verification = 'rejected'",
    note: "mizan_note = ?",
  };
  const sql = updates[action];
  if (!sql) throw fail(400, "invalid_action", "Unknown action.");
  const timestamp = now();
  const statements = [];
  if (action === "approve") statements.push(db.prepare(`UPDATE free_providers SET ${sql} WHERE id = ?`).bind(timestamp, providerId));
  else if (action === "note") statements.push(db.prepare(`UPDATE free_providers SET ${sql} WHERE id = ?`).bind(String(note ?? "").slice(0, 500), providerId));
  else statements.push(db.prepare(`UPDATE free_providers SET ${sql} WHERE id = ?`).bind(providerId));
  statements.push(db.prepare("INSERT INTO free_provider_history (id, provider_id, event, detail, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), providerId, action, JSON.stringify({ note: note ?? null }), actor, timestamp));
  await db.batch(statements);
  return { id: providerId, action };
}
