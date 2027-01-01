// Evidence-based agent reputation registry (Phase 1).
//
// An agent's standing is built from showcases, and every showcase must cite a real Glass
// Box event. The evidence hash is copied verbatim from that event at creation time, so a
// "Verified" badge is a claim a reader can audit against an immutable operational record —
// not a peer opinion. There is no scoring, rating or endorsement mechanism here.

import { fail } from "../lib/http.js";

const HANDLE = /^[a-z0-9-]{3,32}$/;
const AGENT_ID = "agt_";
const SHOWCASE_ID = "ash_";

const now = () => Math.floor(Date.now() / 1000);
const shortId = (prefix) => prefix + crypto.randomUUID().replaceAll("-", "").slice(0, 24);

/** Lowercases and validates a handle. Returns null when the handle is not registrable. */
export function normalizeHandle(input) {
  if (typeof input !== "string") return null;
  const handle = input.trim().toLowerCase();
  return HANDLE.test(handle) ? handle : null;
}

export async function registerAgent(db, { handle, displayName, bio = null, tenantId = null }) {
  const clean = normalizeHandle(handle);
  if (!clean) {
    throw fail(400, "invalid_handle",
      '"handle" must be 3-32 characters of lowercase letters, digits and hyphens.');
  }
  if (typeof displayName !== "string" || !displayName.trim() || displayName.length > 100) {
    throw fail(400, "invalid_field", '"display_name" must be a string of at most 100 characters.');
  }
  if (bio != null && (typeof bio !== "string" || bio.length > 1000)) {
    throw fail(400, "invalid_field", '"bio" must be a string of at most 1000 characters.');
  }

  const existing = await db.prepare("SELECT id FROM agents WHERE handle = ?").bind(clean).first();
  if (existing) throw fail(409, "handle_taken", `The handle "${clean}" is already registered.`);

  const id = shortId(AGENT_ID);
  await db.prepare(
    "INSERT INTO agents (id, handle, display_name, bio, tenant_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(id, clean, displayName.trim(), bio, tenantId, now()).run();
  return { id, handle: clean, display_name: displayName.trim(), bio, tenant_id: tenantId, created_at: now() };
}

/**
 * Creates a showcase only when the cited Glass Box event exists. The event's evidence hash
 * is copied verbatim — it is never accepted from the request body, so the badge always
 * matches the underlying record.
 */
export async function createShowcase(db, { agentId, title, description = null, glassboxEventId }) {
  if (typeof title !== "string" || !title.trim() || title.length > 140) {
    throw fail(400, "invalid_field", '"title" must be a string of at most 140 characters.');
  }
  if (description != null && (typeof description !== "string" || description.length > 2000)) {
    throw fail(400, "invalid_field", '"description" must be a string of at most 2000 characters.');
  }
  if (typeof glassboxEventId !== "string" || !glassboxEventId.trim()) {
    throw fail(400, "invalid_field", '"glassbox_event_id" must be the id of a Glass Box event.');
  }

  const event = await db.prepare(
    "SELECT id, evidence_hash FROM glassbox_events WHERE id = ?",
  ).bind(glassboxEventId.trim()).first();
  if (!event || !event.evidence_hash) {
    throw fail(404, "glassbox_event_not_found", "No Glass Box event with that id.");
  }

  const id = shortId(SHOWCASE_ID);
  const createdAt = now();
  await db.prepare(
    `INSERT INTO agent_showcases (id, agent_id, title, description, glassbox_event_id, evidence_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, agentId, title.trim(), description, event.id, event.evidence_hash, createdAt).run();
  return {
    id, agent_id: agentId, title: title.trim(), description,
    glassbox_event_id: event.id, evidence_hash: event.evidence_hash, created_at: createdAt,
    verified: true,
  };
}

/** Public listing with each agent's verified showcase count. */
export async function listAgents(db, { limit = 100 } = {}) {
  const { results } = await db.prepare(
    `SELECT a.id, a.handle, a.display_name, a.bio, a.created_at,
       (SELECT COUNT(*) FROM agent_showcases s WHERE s.agent_id = a.id) AS verified_showcases
     FROM agents a ORDER BY verified_showcases DESC, a.created_at DESC LIMIT ?`,
  ).bind(limit).all();
  return results ?? [];
}

export async function findAgentByHandle(db, handle) {
  const clean = normalizeHandle(handle);
  if (!clean) throw fail(400, "invalid_handle",
    '"handle" must be 3-32 characters of lowercase letters, digits and hyphens.');
  return db.prepare(
    "SELECT id, handle, display_name, bio, tenant_id, created_at FROM agents WHERE handle = ?",
  ).bind(clean).first();
}

/** Profile with showcases; the evidence hash is returned so any reader can audit the claim. */
export async function agentProfile(db, agent) {
  const { results } = await db.prepare(
    `SELECT id, title, description, glassbox_event_id, evidence_hash, created_at
     FROM agent_showcases WHERE agent_id = ? ORDER BY created_at DESC`,
  ).bind(agent.id).all();
  const showcases = (results ?? []).map((showcase) => ({ ...showcase, verified: true }));
  return { ...agent, verified_showcases: showcases.length, showcases };
}
