// Glass Box: metadata-only operational accountability.
//
// The schema and this builder are allowlists. A caller cannot store a prompt, a message, a
// tool argument, a tool result, a file, a credential or an arbitrary object even by mistake:
// unknown fields are dropped before the insert.

import { evidenceHash, metadataOnly, referenceFor, sanitizeError } from "./redaction.js";

export const GLASSBOX_EVENTS = Object.freeze([
  "integration.connected",
  "integration.revoked",
  "integration.verification_failed",
  "tool.started",
  "tool.succeeded",
  "tool.failed",
  "tool.denied",
  "support.granted",
  "support.revoked",
  "support.accessed",
  "deployment.updated",
  "glassbox.exported",
]);

const STATUSES = new Set(["started", "succeeded", "failed", "denied", "revoked", "uncertain"]);
const ACTOR_TYPES = new Set(["customer", "operator", "system"]);
const EVENT_SET = new Set(GLASSBOX_EVENTS);
const REF = /^[a-z][a-z0-9_-]{1,64}$/;
const SCOPE = /^[a-z][a-z0-9_.:-]{1,80}$/;

const FIELDS = Object.freeze([
  "event", "actor_type", "actor_ref", "skill_id", "tool_id", "provider",
  "connected_account_ref", "permission_scope", "resource_ref", "status", "error_code",
  "resource_units", "evidence_hash",
]);

const id = () => "gbx_" + crypto.randomUUID().replaceAll("-", "");

function cleanRef(value) {
  return typeof value === "string" && REF.test(value) ? value : null;
}

/** Projects untrusted input onto the Glass Box allowlist. Exported for verification tests. */
export function projectGlassBoxEvent(input) {
  const safe = metadataOnly(input, FIELDS);
  if (!EVENT_SET.has(safe.event)) throw new TypeError("glassbox event is not in the allowlist");
  if (!ACTOR_TYPES.has(safe.actor_type)) throw new TypeError("glassbox actor_type is invalid");
  if (!STATUSES.has(safe.status)) throw new TypeError("glassbox status is invalid");
  return {
    event: safe.event,
    actor_type: safe.actor_type,
    actor_ref: cleanRef(safe.actor_ref),
    skill_id: cleanRef(safe.skill_id),
    tool_id: cleanRef(safe.tool_id),
    provider: cleanRef(safe.provider),
    connected_account_ref: cleanRef(safe.connected_account_ref),
    permission_scope: typeof safe.permission_scope === "string" && SCOPE.test(safe.permission_scope)
      ? safe.permission_scope : null,
    resource_ref: cleanRef(safe.resource_ref),
    status: safe.status,
    error_code: cleanRef(safe.error_code),
    resource_units: Number.isSafeInteger(safe.resource_units) && safe.resource_units >= 0
      ? safe.resource_units : null,
    evidence_hash: typeof safe.evidence_hash === "string" && /^sha256:[a-f0-9]{64}$/.test(safe.evidence_hash)
      ? safe.evidence_hash : null,
  };
}

/** One-way connected-account reference. The provider id never reaches Glass Box. */
export function connectedAccountReference(tenantId, connectedAccountId) {
  return referenceFor("ca", tenantId, connectedAccountId);
}

/**
 * Appends one metadata-only event. Returns the event id and evidence hash.
 * `tenantId` is stored as a reference column, not inside the payload.
 */
export async function recordGlassBoxEvent(db, { tenantId = null, ...input }) {
  const event = projectGlassBoxEvent(input);
  if (!event.evidence_hash) {
    event.evidence_hash = await evidenceHash({
      event: event.event, tenant_id: tenantId, tool_id: event.tool_id,
      provider: event.provider, status: event.status, error_code: event.error_code,
      resource_units: event.resource_units,
    });
  }
  const eventId = id();
  await db.prepare(`INSERT INTO glassbox_events
    (id, tenant_id, event, actor_type, actor_ref, skill_id, tool_id, provider,
     connected_account_ref, permission_scope, resource_ref, status, error_code, resource_units,
     evidence_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(eventId, tenantId, event.event, event.actor_type, event.actor_ref, event.skill_id,
      event.tool_id, event.provider, event.connected_account_ref, event.permission_scope,
      event.resource_ref, event.status, event.error_code, event.resource_units, event.evidence_hash,
      Math.floor(Date.now() / 1000))
    .run();
  return { id: eventId, evidence_hash: event.evidence_hash };
}

/** A recorder bound to one tenant and actor. Route handlers pass this to integrations. */
export function glassBoxRecorder(db, { tenantId, actorType = "customer", actorRef = "verified-session" }) {
  return Object.freeze({
    record(input) {
      const clean = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
      return recordGlassBoxEvent(db, { tenantId, actor_type: actorType, actor_ref: actorRef, ...clean });
    },
    error(input, error) {
      const { code } = sanitizeError(error);
      return recordGlassBoxEvent(db, {
        ...input, tenantId, actor_type: actorType, actor_ref: actorRef,
        status: "failed", error_code: code,
      });
    },
  });
}

/** Tenant-scoped read. A tenant id from a verified session; never from request input. */
export async function listGlassBoxEvents(db, { tenantId, limit = 100 }) {
  const { results } = await db.prepare(`SELECT id, event, actor_type, actor_ref, skill_id, tool_id,
    provider, connected_account_ref, permission_scope, resource_ref, status, error_code,
    resource_units, evidence_hash, created_at FROM glassbox_events
    WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?`).bind(tenantId, limit).all();
  return results ?? [];
}

/** Operator metadata view: no tenant content exists in this table by construction. */
export async function listAllGlassBoxEvents(db, { limit = 100 } = {}) {
  const { results } = await db.prepare(`SELECT id, tenant_id, event, actor_type, actor_ref,
    skill_id, tool_id, provider, connected_account_ref, permission_scope, resource_ref, status,
    error_code, resource_units, evidence_hash, created_at FROM glassbox_events
    ORDER BY created_at DESC LIMIT ?`).bind(limit).all();
  return results ?? [];
}
