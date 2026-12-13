// Discovery synchronization.
//
// One bounded run: fetch a source, validate it, normalize it, diff it against what is stored,
// and update the registry in a single pass. Guarantees:
//
//   - Fail-safe: a failed, invalid or partial fetch throws before any write, so the last
//     known-good catalog is untouched (the source row only records the failure).
//   - Never destructive: an upstream removal marks the provider unavailable, it never
//     deletes a row that has history or usage.
//   - Operator decisions win: mizan_enabled/approved/note and verification are never
//     overwritten by upstream data.
//   - Auditable: every add/change/removal/disable is appended to free_provider_history.

import { hash as hashHex } from "../shared.js";
import { classifyProvider } from "./free-inference.js";

function providerKey(sourceId, name) {
  return sourceId + ":" + name.trim().toLowerCase();
}

// Every customer-relevant field must participate, or an upstream edit to (say) the signup or
// docs URL, the evidence list, the access classification or a policy field would be silently
// dropped because the provider name and model list happened to stay the same.
async function providerHash(provider) {
  const classification = classifyProvider({
    free_type: provider.upstreamFreeType, access_method: provider.upstreamAccessMethod, channel: provider.upstreamChannel,
  });
  const fields = {
    name: provider.name,
    website: provider.website,
    docsUrl: provider.docsUrl,
    signupUrl: provider.signupUrl,
    baseUrl: provider.baseUrl,
    evidenceUrls: [...(provider.evidenceUrls ?? [])].sort(),
    classification: [classification.freeAccessType, classification.connectionMethod],
    upstream: [provider.upstreamFreeType, provider.upstreamAccessMethod, provider.upstreamChannel],
    cardRequired: provider.cardRequired,
    status: [provider.upstreamStatus, provider.upstreamVerified, provider.upstreamVerifiedMethod],
    policies: [provider.retentionPolicy ?? null, provider.trainingPolicy ?? null],
    notes: provider.notes,
    models: provider.models.map((m) => [m.name, m.cost, m.contextTokens, m.modality, m.rpm, m.tpm, m.rpd, m.tpd, m.verified]),
  };
  return await hashHex(JSON.stringify(fields));
}

/**
 * Runs one synchronization for one source adapter against the D1 database.
 * Returns a summary: { source, imported, added, changed, removed, unchanged, models, dataVersion }.
 */
export async function syncSource(db, adapter, { now = () => Math.floor(Date.now() / 1000) } = {}) {
  const timestamp = now();
  // Fetch and validate first: any failure here leaves stored data untouched.
  let catalog;
  try {
    catalog = await adapter.fetchCatalog();
  } catch (error) {
    await recordSourceFailure(db, adapter, error, timestamp);
    throw error;
  }

  const existingSource = await db.prepare("SELECT id FROM free_provider_sources WHERE id = ?").bind(adapter.id).first();
  if (!existingSource) {
    await db.prepare(`INSERT INTO free_provider_sources (id, kind, source_repo, source_url, schema_url, last_attempt_at)
      VALUES (?, ?, ?, ?, ?, ?)`).bind(adapter.id, adapter.kind, adapter.sourceRepo ?? null, adapter.sourceUrl, adapter.schemaUrl ?? null, timestamp).run();
  }

  const { results: existing } = await db.prepare("SELECT * FROM free_providers WHERE source_id = ?").bind(adapter.id).all();
  const byId = new Map(existing.map((row) => [row.id, row]));
  const summary = { source: adapter.id, imported: 0, added: 0, changed: 0, removed: 0, unchanged: 0, models: 0, dataVersion: catalog.dataVersion ?? null };

  const statements = [];
  const history = [];
  const seen = new Set();

  for (const provider of catalog.providers) {
    const id = providerKey(adapter.id, provider.name);
    seen.add(id);
    summary.imported += 1;
    summary.models += provider.models.length;
    const contentHash = await providerHash(provider);
    const prior = byId.get(id);
    const classification = classifyProvider({
      free_type: provider.upstreamFreeType, access_method: provider.upstreamAccessMethod,
      channel: provider.upstreamChannel,
    });
    // A provider whose two dimensions are not established stays pending review, never public.
    const fullyClassified = classification.freeAccessType && classification.connectionMethod;
    const evidence = JSON.stringify(provider.evidenceUrls);

    if (!prior) {
      statements.push(db.prepare(`INSERT INTO free_providers (id, source_id, name, website, docs_url, signup_url, base_url,
        free_access_type, connection_method, upstream_free_type, upstream_access_method, upstream_channel, card_required,
        notes, upstream_status, upstream_verified, upstream_verified_method, evidence_urls, retention_policy, training_policy,
        verification, first_seen_at, last_seen_at, changed_at, content_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, adapter.id, provider.name, provider.website, provider.docsUrl, provider.signupUrl, provider.baseUrl,
          classification.freeAccessType, classification.connectionMethod, provider.upstreamFreeType,
          provider.upstreamAccessMethod, provider.upstreamChannel,
          provider.cardRequired === null ? null : Number(provider.cardRequired), provider.notes,
          provider.upstreamStatus, provider.upstreamVerified, provider.upstreamVerifiedMethod, evidence,
          provider.retentionPolicy ?? null, provider.trainingPolicy ?? null,
          fullyClassified ? "imported" : "pending_review", timestamp, timestamp, timestamp, contentHash));
      history.push(["added", id, { free_access_type: classification.freeAccessType, connection_method: classification.connectionMethod, reasons: classification.reasons }]);
      summary.added += 1;
    } else if (prior.content_hash !== contentHash) {
      // Upstream changed: refresh upstream columns and classification, keep mizan_* and verification.
      statements.push(db.prepare(`UPDATE free_providers SET name = ?, website = ?, docs_url = ?, signup_url = ?, base_url = ?,
        free_access_type = ?, connection_method = ?, upstream_free_type = ?, upstream_access_method = ?, upstream_channel = ?,
        card_required = ?, notes = ?, upstream_status = ?, upstream_verified = ?, upstream_verified_method = ?,
        evidence_urls = ?, retention_policy = ?, training_policy = ?, last_seen_at = ?, changed_at = ?, content_hash = ?
        WHERE id = ?`)
        .bind(provider.name, provider.website, provider.docsUrl, provider.signupUrl, provider.baseUrl,
          classification.freeAccessType, classification.connectionMethod, provider.upstreamFreeType,
          provider.upstreamAccessMethod, provider.upstreamChannel,
          provider.cardRequired === null ? null : Number(provider.cardRequired), provider.notes,
          provider.upstreamStatus, provider.upstreamVerified, provider.upstreamVerifiedMethod, evidence,
          provider.retentionPolicy ?? null, provider.trainingPolicy ?? null,
          timestamp, timestamp, contentHash, id));
      history.push(["changed", id, { verification_kept: prior.verification, enabled_kept: prior.mizan_enabled }]);
      summary.changed += 1;
    } else {
      statements.push(db.prepare("UPDATE free_providers SET last_seen_at = ? WHERE id = ?").bind(timestamp, id));
      summary.unchanged += 1;
    }

    for (const model of provider.models) {
      const modelHash = await hashHex(JSON.stringify([model.name, model.cost, model.contextTokens, model.rpm, model.rpd]));
      statements.push(db.prepare(`INSERT INTO free_provider_models (provider_id, name, cost, context_tokens, modality, rpm, tpm, rpd, tpd, upstream_verified, content_hash, first_seen_at, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (provider_id, name) DO UPDATE SET
        cost = excluded.cost, context_tokens = excluded.context_tokens, modality = excluded.modality,
        rpm = excluded.rpm, tpm = excluded.tpm, rpd = excluded.rpd, tpd = excluded.tpd,
        upstream_verified = excluded.upstream_verified, content_hash = excluded.content_hash, last_seen_at = excluded.last_seen_at`)
        .bind(id, model.name, model.cost, model.contextTokens, model.modality, model.rpm, model.tpm, model.rpd, model.tpd, model.verified, modelHash, timestamp, timestamp));
    }
  }

  // Upstream removal: keep the row (history/usage), mark it unavailable, disable it.
  for (const row of existing) {
    if (seen.has(row.id)) continue;
    statements.push(db.prepare(`UPDATE free_providers SET upstream_status = 'removed_upstream', mizan_enabled = 0,
      changed_at = ? WHERE id = ?`).bind(timestamp, row.id));
    history.push(["removed_upstream", row.id, { prior_status: row.upstream_status }]);
    summary.removed += 1;
  }

  for (const [event, providerId, detail] of history) {
    statements.push(db.prepare("INSERT INTO free_provider_history (id, provider_id, event, detail, actor, created_at) VALUES (?, ?, ?, ?, 'sync', ?)")
      .bind(crypto.randomUUID(), providerId, event, JSON.stringify(detail), timestamp));
  }
  statements.push(db.prepare(`UPDATE free_provider_sources SET last_attempt_at = ?, last_success_at = ?, last_error = NULL,
    providers_seen = ?, health = 'ok', data_version = ? WHERE id = ?`)
    .bind(timestamp, timestamp, summary.imported, summary.dataVersion, adapter.id));

  await db.batch(statements);
  return Object.freeze(summary);
}

async function recordSourceFailure(db, adapter, error, timestamp) {
  const code = /^[a-z_]+$/.test(error?.message ?? "") ? error.message : "source_error";
  const prior = await db.prepare("SELECT id, health FROM free_provider_sources WHERE id = ?").bind(adapter.id).first();
  if (prior) {
    await db.prepare("UPDATE free_provider_sources SET last_attempt_at = ?, last_error = ?, health = ? WHERE id = ?")
      .bind(timestamp, code, "degraded", adapter.id).run();
  } else {
    await db.prepare(`INSERT INTO free_provider_sources (id, kind, source_repo, source_url, schema_url, last_attempt_at, last_error, health)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'degraded')`).bind(adapter.id, adapter.kind, adapter.sourceRepo ?? null, adapter.sourceUrl, adapter.schemaUrl ?? null, timestamp, code).run();
  }
}
