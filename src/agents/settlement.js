// Agent settlement seed: minimal double-signed netting statements over Glass Box receipts.
//
// This is the seed of the agent-to-agent netting proposal (a2aproject/A2A#2483), planted on
// the receipts the platform already records. Two agent identities exchange services; every
// exchange is a glassbox_events row. A netting statement collapses one period of that
// exchange into a single deterministic summary: gross units each direction, who owes whom,
// and a hash over the canonical sorted line set. Two distinct signatures flip it to
// "double_signed". The line data stays in glassbox_events — nothing is copied, so any
// statement can be re-derived and audited against the immutable record.
//
// Intentionally NOT here (deferred): dispute machine, external payment rails, credit limits.

import { fail } from "../lib/http.js";

const STATEMENT_ID = "sst_";
const MAX_PERIOD_DAYS = 366;

const now = () => Math.floor(Date.now() / 1000);
const shortId = (prefix) => prefix + crypto.randomUUID().replaceAll("-", "").slice(0, 24);

function requireHandle(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw fail(400, "invalid_field", `"${field}" is required and must be a string.`);
  }
  return value.trim().toLowerCase();
}

function requireTimestamp(value, field) {
  const parsed = typeof value === "string" ? Date.parse(value) : Number(value);
  const seconds = Number.isFinite(parsed)
    ? (typeof value === "string" ? Math.floor(parsed / 1000) : Math.floor(parsed))
    : NaN;
  if (!Number.isInteger(seconds) || seconds < 0) {
    throw fail(400, "invalid_field", `"${field}" must be a unix timestamp (seconds) or an ISO date string.`);
  }
  return seconds;
}

/**
 * Canonical JSON: object keys sorted, arrays in given order, no insignificant whitespace.
 * Determinism of the statement hash rests entirely on this encoding.
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Builds a netting statement for two agents over one period.
 *
 * Convention: a glassbox_events row with actor_ref = agentA records units agentA consumed
 * from agentB (A owes B), and actor_ref = agentB the reverse. Anything else in the period
 * is outside this pair's statement. The hash covers the sorted line set, so the same
 * receipts always produce the same hash.
 */
export async function buildNettingStatement(db, { agentA, agentB, periodStart, periodEnd }) {
  const a = requireHandle(agentA, "agent_a");
  const b = requireHandle(agentB, "agent_b");
  if (a === b) throw fail(400, "invalid_field", '"agent_a" and "agent_b" must be different agents.');

  const start = requireTimestamp(periodStart, "period_start");
  const end = requireTimestamp(periodEnd, "period_end");
  if (end <= start) throw fail(400, "invalid_field", '"period_end" must be after "period_start".');
  if (end - start > MAX_PERIOD_DAYS * 86400) {
    throw fail(400, "invalid_field", `The period may span at most ${MAX_PERIOD_DAYS} days.`);
  }

  const { results } = await db.prepare(
    `SELECT id, actor_ref, resource_units, evidence_hash, created_at
     FROM glassbox_events
     WHERE created_at >= ? AND created_at < ? AND actor_ref IN (?, ?)
       AND resource_units IS NOT NULL AND resource_units > 0
     ORDER BY created_at ASC, id ASC`,
  ).bind(start, end, a, b).all();

  const lines = (results ?? []).map((event) => ({
    event_id: event.id,
    debtor: event.actor_ref === a ? a : b,
    creditor: event.actor_ref === a ? b : a,
    units: event.resource_units,
    evidence_hash: event.evidence_hash ?? null,
    created_at: event.created_at,
  })).sort((x, y) => (x.event_id < y.event_id ? -1 : x.event_id > y.event_id ? 1 : 0));

  const grossA = lines.filter((line) => line.debtor === a).reduce((sum, line) => sum + line.units, 0);
  const grossB = lines.filter((line) => line.debtor === b).reduce((sum, line) => sum + line.units, 0);
  const netUnits = Math.abs(grossA - grossB);
  const statement = {
    id: shortId(STATEMENT_ID),
    agent_a: a,
    agent_b: b,
    period_start: start,
    period_end: end,
    line_count: lines.length,
    total_units: grossA + grossB,
    gross: { [a]: grossA, [b]: grossB },
    net_units: netUnits,
    // Net payable direction: the agent that consumed more on balance owes the other.
    // Equal gross on both sides nets to zero and nobody owes anything.
    net_payable: grossA === grossB
      ? null
      : { debtor: grossA > grossB ? a : b, creditor: grossA > grossB ? b : a, units: netUnits },
    lines,
    signatures: [],
    status: "draft",
    created_at: now(),
  };
  statement.statement_hash = "sha256:" + await sha256Hex(
    canonicalJson({ agent_a: a, agent_b: b, period_start: start, period_end: end, lines }),
  );

  await db.prepare(
    `INSERT INTO settlement_statements
       (id, agent_a, agent_b, period_start, period_end, statement_hash, signatures, line_count, total_units, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    statement.id, a, b, start, end, statement.statement_hash,
    JSON.stringify([]), lines.length, statement.total_units, statement.created_at,
  ).run();

  return statement;
}

async function loadStatement(db, id) {
  const row = await db.prepare(
    `SELECT id, agent_a, agent_b, period_start, period_end, statement_hash, signatures,
            line_count, total_units, created_at
     FROM settlement_statements WHERE id = ?`,
  ).bind(id).first();
  if (!row) throw fail(404, "statement_not_found", "No settlement statement with that id.");
  return row;
}

function withDerivedStatus(row) {
  const signatures = JSON.parse(row.signatures || "[]");
  const distinct = new Set(signatures.map((entry) => entry.signer));
  return {
    ...row,
    signatures,
    // Status is derived, never stored: two distinct signatures = countersigned.
    status: distinct.size >= 2 ? "double_signed" : "draft",
  };
}

/**
 * Appends one signature. A signer may sign once; a third distinct signature is refused —
 * the statement model in this seed is exactly two counterparties.
 */
export async function signStatement(db, statementId, { signer, signature }) {
  if (typeof signer !== "string" || !signer.trim()) {
    throw fail(400, "invalid_field", '"signer" is required and must be a string.');
  }
  if (typeof signature !== "string" || !signature.trim() || signature.length > 512) {
    throw fail(400, "invalid_field", '"signature" is required and must be a string of at most 512 characters.');
  }
  const cleanSigner = signer.trim().toLowerCase();
  const row = await loadStatement(db, statementId);
  const signatures = JSON.parse(row.signatures || "[]");
  if (signatures.some((entry) => entry.signer === cleanSigner)) {
    throw fail(409, "already_signed", `"${cleanSigner}" has already signed this statement.`);
  }
  if (new Set([...signatures.map((entry) => entry.signer), cleanSigner]).size > 2) {
    throw fail(409, "too_many_signers", "A settlement statement has exactly two counterparties.");
  }
  signatures.push({ signer: cleanSigner, signature: signature.trim(), signed_at: now() });
  await db.prepare("UPDATE settlement_statements SET signatures = ? WHERE id = ?")
    .bind(JSON.stringify(signatures), statementId).run();
  return withDerivedStatus({ ...row, signatures: JSON.stringify(signatures) });
}

export async function getStatement(db, id) {
  return withDerivedStatus(await loadStatement(db, id));
}

/** Lists statements involving one agent, newest first. */
export async function listStatements(db, { agent, limit = 100 } = {}) {
  const clean = requireHandle(agent, "agent");
  const { results } = await db.prepare(
    `SELECT id, agent_a, agent_b, period_start, period_end, statement_hash, signatures,
            line_count, total_units, created_at
     FROM settlement_statements WHERE agent_a = ? OR agent_b = ?
     ORDER BY created_at DESC LIMIT ?`,
  ).bind(clean, clean, limit).all();
  return (results ?? []).map(withDerivedStatus);
}
