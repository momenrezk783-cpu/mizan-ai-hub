// Customer-granted support access.
//
// The customer, not the operator, creates a grant. A grant is scoped, time-limited and
// revocable, and every use is appended to Glass Box. Content scopes are rejected: there is
// no grant that would let support read prompts, files, tool arguments, tool results or
// credentials through this mechanism.

import { fail } from "../lib/http.js";
import { redactText } from "./redaction.js";

export const SUPPORT_SCOPES = Object.freeze({
  account_metadata: "Account name, plan, activation state and usage counters.",
  billing: "Invoices, top-ups, refunds and wallet ledger entries.",
  integration_status: "Connected-account app and status metadata. Never credentials or payloads.",
  glassbox_metadata: "Glass Box metadata events for this tenant.",
  technical_diagnostics: "Sanitized error codes and request ids. Never request or response bodies.",
});

export const SUPPORT_LIMITS = Object.freeze({
  minSeconds: 900,
  defaultSeconds: 24 * 3600,
  maxSeconds: 72 * 3600,
  maxActivePerTenant: 5,
});

const CONTENT_SCOPE = /(content|prompt|message|argument|result|credential|token|secret|payload|file|body|email|transcript)/i;
const OPERATOR = /^[a-z0-9][a-z0-9._-]{2,60}$/;
const GRANT_ID = /^sup_[a-f0-9]{24}$/;
const id = () => "sup_" + crypto.randomUUID().replaceAll("-", "").slice(0, 24);
const now = () => Math.floor(Date.now() / 1000);

export function assertSupportScope(scope) {
  if (typeof scope !== "string" || CONTENT_SCOPE.test(scope) || !Object.hasOwn(SUPPORT_SCOPES, scope)) {
    throw fail(400, "invalid_support_scope",
      "Choose one of the metadata scopes. Support access cannot include customer content or credentials.");
  }
  return scope;
}

export function validateSupportGrant(input) {
  assertSupportScope(input.scope);
  const operatorRef = typeof input.operatorRef === "string" ? input.operatorRef.trim().toLowerCase() : "";
  if (!OPERATOR.test(operatorRef)) {
    throw fail(400, "invalid_operator", "Name the support team or operator reference.");
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 10 || reason.length > 300) {
    throw fail(400, "invalid_reason", "Give a reason between 10 and 300 characters.");
  }
  const expiresIn = input.expiresIn ?? SUPPORT_LIMITS.defaultSeconds;
  if (!Number.isSafeInteger(expiresIn) || expiresIn < SUPPORT_LIMITS.minSeconds ||
      expiresIn > SUPPORT_LIMITS.maxSeconds) {
    throw fail(400, "invalid_expiry", "Support access must expire between 15 minutes and 72 hours.");
  }
  return { scope: input.scope, operatorRef, reason: redactText(reason), expiresIn };
}

export async function grantSupportAccess(db, { tenantId, grantedBy, glassbox, ...input }) {
  const grant = validateSupportGrant(input);
  const active = await db.prepare(`SELECT COUNT(*) AS total FROM support_access_grants
    WHERE tenant_id = ? AND revoked_at IS NULL AND expires_at > ?`).bind(tenantId, now()).first();
  if ((active?.total ?? 0) >= SUPPORT_LIMITS.maxActivePerTenant) {
    throw fail(409, "support_grant_limit", "Revoke an active support grant before creating another.");
  }
  const grantId = id();
  const createdAt = now();
  await db.prepare(`INSERT INTO support_access_grants
    (id, tenant_id, granted_by, operator_ref, scope, reason, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(grantId, tenantId, grantedBy, grant.operatorRef, grant.scope, grant.reason,
      createdAt, createdAt + grant.expiresIn).run();
  await glassbox?.record({
    event: "support.granted", status: "succeeded", permission_scope: grant.scope,
    resource_ref: grantId,
  });
  return {
    id: grantId, scope: grant.scope, operator_ref: grant.operatorRef,
    created_at: createdAt, expires_at: createdAt + grant.expiresIn, revoked_at: null,
  };
}

export async function listSupportGrants(db, tenantId) {
  const { results } = await db.prepare(`SELECT id, operator_ref, scope, reason, created_at,
    expires_at, revoked_at, last_used_at FROM support_access_grants
    WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50`).bind(tenantId).all();
  return (results ?? []).map((row) => ({ ...row, active: isActive(row) }));
}

export async function listAllSupportGrants(db, { limit = 100 } = {}) {
  const { results } = await db.prepare(`SELECT id, tenant_id, operator_ref, scope, reason,
    created_at, expires_at, revoked_at, last_used_at FROM support_access_grants
    ORDER BY created_at DESC LIMIT ?`).bind(limit).all();
  return (results ?? []).map((row) => ({ ...row, active: isActive(row) }));
}

function isActive(row) {
  const timestamp = now();
  return !row.revoked_at && row.expires_at > timestamp;
}

export async function revokeSupportGrant(db, { tenantId, grantId, actorType, actorRef, glassbox }) {
  if (typeof grantId !== "string" || !GRANT_ID.test(grantId)) {
    throw fail(404, "support_grant_not_found", "Support grant not found.");
  }
  const result = await db.prepare(`UPDATE support_access_grants SET revoked_at = ?
    WHERE id = ? AND tenant_id = ? AND revoked_at IS NULL`).bind(now(), grantId, tenantId).run();
  if (!(result?.meta?.changes ?? 0)) {
    throw fail(404, "support_grant_not_found", "Support grant not found.");
  }
  await glassbox?.record({
    event: "support.revoked", status: "revoked", resource_ref: grantId,
    ...(actorType ? { actor_type: actorType } : {}),
    ...(actorRef ? { actor_ref: actorRef } : {}),
  });
  return { id: grantId, revoked: true };
}

/**
 * Checks and consumes one scoped grant. The caller must already be an authenticated operator;
 * this function proves the customer authorized the scope, then records the access.
 */
export async function useSupportGrant(db, { tenantId, grantId, scope, operatorRef, glassbox }) {
  assertSupportScope(scope);
  if (typeof grantId !== "string" || !GRANT_ID.test(grantId)) {
    throw fail(403, "support_not_granted", "The customer has not granted this support access.");
  }
  const row = await db.prepare(`SELECT id, scope, operator_ref, expires_at, revoked_at
    FROM support_access_grants WHERE id = ? AND tenant_id = ?`).bind(grantId, tenantId).first();
  if (!row || row.revoked_at || row.expires_at <= now() || row.scope !== scope ||
      (operatorRef && row.operator_ref !== operatorRef)) {
    throw fail(403, "support_not_granted", "The customer has not granted this support access.");
  }
  await db.prepare("UPDATE support_access_grants SET last_used_at = ? WHERE id = ? AND tenant_id = ?")
    .bind(now(), grantId, tenantId).run();
  await glassbox?.record({
    event: "support.accessed", status: "succeeded", permission_scope: scope,
    actor_type: "operator", actor_ref: row.operator_ref, resource_ref: grantId,
  });
  return row;
}
