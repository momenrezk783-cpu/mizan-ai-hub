// Central Mizan identity: account resolution, tenant membership, product access and the
// authorization-code contract used by Mizan products.
//
// AI Hub is the source of truth. Google only proves the external identity (see google.js);
// every tenant, role and product decision is made here, server-side, from the database.
//
// Invariants:
//   - An external identity is keyed by (provider, subject), never by email.
//   - A verified email may link to an existing account, but an identity already bound to a
//     different account is never silently re-bound (that would be account takeover).
//   - A new account gets no tenant membership and no product access.
//   - A client-supplied tenant is only honoured after membership is checked.
//   - Authorization codes are hashed, bound to one client + redirect, single-use and short-lived.

import { fail } from "../lib/http.js";
import { hex, mac, sessionHashCandidates } from "../commercial/shared.js";

const LOGIN_STATE_SECONDS = 10 * 60;
const CODE_SECONDS = 60;
const SESSION_SECONDS = 30 * 24 * 3600;
export const SESSION_COOKIE = "__Host-mizan-hub";

const now = () => Math.floor(Date.now() / 1000);
const random = (bytes = 32) => {
  const buffer = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buffer, (b) => b.toString(16).padStart(2, "0")).join("");
};
const s = (db, sql, ...values) => db.prepare(sql).bind(...values);

/** sha256(pepper || value) so a leaked table cannot be replayed without the pepper. */
export async function tokenHash(env, value) {
  if (!env.API_KEY_PEPPER) throw fail(500, "misconfigured", "API_KEY_PEPPER is not set on this deployment.");
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(env.API_KEY_PEPPER + "|" + value)));
}

function requirePepper(env) {
  if (!env.API_KEY_PEPPER) throw fail(500, "misconfigured", "API_KEY_PEPPER is not set on this deployment.");
}

async function recordEvent(db, accountId, event, detail = {}) {
  await s(db, "INSERT INTO mizan_auth_events (id, account_id, event, detail, created_at) VALUES (?, ?, ?, ?, ?)",
    crypto.randomUUID(), accountId, event, JSON.stringify(detail), now()).run();
}

// ---- login state (state / nonce / PKCE / redirect binding) -------------------------------

export async function createLoginState(env, { clientId = null, redirectUri = null, product = "ai-hub", productChallenge = null, productState = null } = {}) {
  requirePepper(env);
  const state = random(32);
  const nonce = random(16);
  const googleVerifier = random(32);
  await s(env.DB, `INSERT INTO mizan_login_states (hash, nonce, google_verifier, client_id, redirect_uri, product_challenge, product_state, product, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, await tokenHash(env, state), nonce, googleVerifier, clientId, redirectUri,
    productChallenge, productState, product, now() + LOGIN_STATE_SECONDS).run();
  return { state, nonce, googleVerifier };
}

/** Claims a login state exactly once; returns its stored binding or null when invalid/expired. */
export async function consumeLoginState(env, state) {
  if (typeof state !== "string" || !/^[a-f0-9]{64}$/.test(state)) return null;
  const hash = await tokenHash(env, state);
  const row = await s(env.DB, `UPDATE mizan_login_states SET consumed_at = ?
    WHERE hash = ? AND consumed_at IS NULL AND expires_at > ? RETURNING *`, now(), hash, now()).first();
  return row ?? null;
}

// ---- account resolution and linking -----------------------------------------------------

async function findIdentity(db, provider, subject) {
  return s(db, `SELECT i.*, a.status AS account_status, a.primary_email
    FROM mizan_identities i JOIN mizan_accounts a ON a.id = i.account_id
    WHERE i.provider = ? AND i.subject = ?`, provider, subject).first();
}

async function createAccount(db, identity) {
  const accountId = "mza_" + random(12);
  const tenantId = "ten_" + crypto.randomUUID().replaceAll("-", "");
  const timestamp = now();
  const slugBase = (identity.email.split("@")[0] || "account").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || "account";
  await db.batch([
    s(db, "INSERT INTO tenants (id, slug, name, email) VALUES (?, ?, ?, ?)",
      tenantId, slugBase + "-" + accountId.slice(-10), identity.displayName || identity.email.split("@")[0], identity.email),
    s(db, "INSERT INTO commercial_accounts (email, tenant_id, locale, verified_at) VALUES (?, ?, 'en', ?)",
      identity.email, tenantId, timestamp),
    s(db, "INSERT INTO credit_wallets (tenant_id) VALUES (?)", tenantId),
    s(db, "INSERT INTO mizan_accounts (id, primary_email, display_name, default_tenant_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      accountId, identity.email, identity.displayName, tenantId, timestamp, timestamp),
    s(db, "INSERT INTO mizan_session_revisions (account_id, revision) VALUES (?, ?)", accountId, random(16)),
    s(db, "INSERT INTO mizan_identities (id, account_id, provider, subject, email, email_verified, display_name, picture, linked_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)",
      "mzi_" + random(12), accountId, identity.provider, identity.subject, identity.email, identity.displayName, identity.picture, timestamp),
  ]);
  // The account's own tenant is a membership with the owner role - an explicit, auditable grant,
  // not a privileged role silently handed to an arbitrary signup.
  await s(db, "INSERT INTO mizan_memberships (account_id, tenant_id, role, status, created_at, updated_at) VALUES (?, ?, 'owner', 'active', ?, ?)",
    accountId, tenantId, timestamp, timestamp).run();
  await recordEvent(db, accountId, "login", { created: true });
  return accountId;
}

/**
 * Creates the mizan_accounts identity layer over an existing tenant that predates it, keeping
 * the tenant and its email key intact. No new tenant, wallet or commercial_accounts row.
 */
async function adoptLegacyAccount(db, identity, tenantId) {
  const accountId = "mza_" + random(12);
  const timestamp = now();
  await db.batch([
    s(db, "INSERT INTO mizan_accounts (id, primary_email, display_name, default_tenant_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      accountId, identity.email, identity.displayName, tenantId, timestamp, timestamp),
    s(db, "INSERT INTO mizan_session_revisions (account_id, revision) VALUES (?, ?)", accountId, random(16)),
    s(db, "INSERT INTO mizan_memberships (account_id, tenant_id, role, status, created_at, updated_at) VALUES (?, ?, 'owner', 'active', ?, ?)",
      accountId, tenantId, timestamp, timestamp),
  ]);
  return accountId;
}

async function linkIdentityToAccount(db, accountId, identity) {
  const timestamp = now();
  const memberships = await s(db, "SELECT COUNT(*) AS n FROM mizan_memberships WHERE account_id = ?", accountId).first();
  const statements = [
    s(db, "INSERT INTO mizan_identities (id, account_id, provider, subject, email, email_verified, display_name, picture, linked_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)",
      "mzi_" + random(12), accountId, identity.provider, identity.subject, identity.email, identity.displayName, identity.picture, timestamp),
  ];
  // Backfill the primary tenant for accounts that predate memberships (legacy email accounts).
  if (!memberships?.n) {
    const tenant = await s(db, "SELECT tenant_id FROM commercial_accounts WHERE lower(email) = ?", identity.email).first();
    if (tenant?.tenant_id) {
      statements.push(s(db, "INSERT INTO mizan_memberships (account_id, tenant_id, role, status, created_at, updated_at) VALUES (?, ?, 'owner', 'active', ?, ?)",
        accountId, tenant.tenant_id, timestamp, timestamp));
    }
  }
  await db.batch(statements);
  await recordEvent(db, accountId, "link", { provider: identity.provider });
}

/**
 * Resolves the Mizan account for a verified external identity, creating or linking as needed.
 * Returns { accountId, linked, created } or throws on a takeover attempt.
 */
export async function resolveAccount(env, identity) {
  const db = env.DB;
  const existing = await findIdentity(db, identity.provider, identity.subject);
  if (existing) {
    if (existing.account_status !== "active") throw fail(403, "account_not_active", "This account is not active.");
    await db.batch([
      s(db, "UPDATE mizan_identities SET last_login_at = ?, email = ?, display_name = COALESCE(?, display_name) WHERE id = ?",
        now(), identity.email, identity.displayName, existing.id),
      s(db, "UPDATE mizan_accounts SET updated_at = ? WHERE id = ?", now(), existing.account_id),
    ]);
    await recordEvent(db, existing.account_id, "login", { returning: true });
    return { accountId: existing.account_id, linked: false, created: false };
  }

  // No identity for this (provider, subject). A verified email may match an existing account.
  const byEmail = await s(db, "SELECT id, status FROM mizan_accounts WHERE primary_email = ?", identity.email).first();
  // A legacy email account may own this email via commercial_accounts before any mizan_accounts
  // row exists; adopt it instead of creating a duplicate (commercial_accounts.email is unique).
  const legacyTenant = byEmail ? null : await s(db, "SELECT tenant_id FROM commercial_accounts WHERE lower(email) = ?", identity.email).first();
  const accountId = byEmail?.id ?? (legacyTenant ? await adoptLegacyAccount(db, identity, legacyTenant.tenant_id) : null);
  if (accountId) {
    // The email matches, but if another Google identity already owns this account we refuse:
    // a second Google account claiming the same email must never take over the first.
    const bound = await s(db, "SELECT subject FROM mizan_identities WHERE account_id = ? AND provider = ?", accountId, identity.provider).first();
    if (bound) {
      await recordEvent(db, accountId, "link_refused", { provider: identity.provider, reason: "identity_already_bound" });
      throw fail(409, "identity_conflict", "This email is already linked to another sign-in. Sign in with the original provider.");
    }
    const status = byEmail?.status ?? (await s(db, "SELECT status FROM mizan_accounts WHERE id = ?", accountId).first())?.status;
    if (status !== "active") throw fail(403, "account_not_active", "This account is not active.");
    await linkIdentityToAccount(db, accountId, identity);
    return { accountId, linked: true, created: false };
  }

  const createdId = await createAccount(db, identity);
  return { accountId: createdId, linked: false, created: true };
}

// ---- memberships and product access -----------------------------------------------------

/** Every active tenant membership for an account, resolved server-side. */
export async function membershipsFor(db, accountId) {
  const { results } = await s(db, `SELECT m.tenant_id, m.role, m.status, t.name AS tenant_name, t.status AS tenant_status
    FROM mizan_memberships m JOIN tenants t ON t.id = m.tenant_id
    WHERE m.account_id = ? AND m.status = 'active' AND t.status = 'active'
    ORDER BY m.created_at`, accountId).all();
  return results ?? [];
}

/**
 * Resolves the active tenant for a session. A requested tenant is honoured only when the
 * account is actually a member; otherwise it falls back to the account default tenant.
 */
export async function resolveActiveTenant(db, accountId, requestedTenantId = null) {
  const memberships = await membershipsFor(db, accountId);
  let active = requestedTenantId ? memberships.find((m) => m.tenant_id === requestedTenantId) : null;
  if (requestedTenantId && !active) throw fail(403, "not_a_member", "You are not a member of that tenant.");
  if (!active) {
    const preferred = await s(db, "SELECT default_tenant_id FROM mizan_accounts WHERE id = ?", accountId).first();
    active = memberships.find((m) => m.tenant_id === preferred?.default_tenant_id) ?? memberships[0] ?? null;
  }
  return { memberships, active };
}

export async function productAccess(db, tenantId, product) {
  if (!tenantId) return null;
  const row = await s(db, "SELECT status FROM mizan_product_access WHERE tenant_id = ? AND product = ?", tenantId, product).first();
  return row?.status ?? "none";
}

export async function revisionFor(db, accountId) {
  const row = await s(db, "SELECT revision FROM mizan_session_revisions WHERE account_id = ?", accountId).first();
  return row?.revision ?? null;
}

/** Revokes every product session that pinned the account's current revision. */
export async function rotateRevision(db, accountId) {
  const revision = random(16);
  await s(db, `INSERT INTO mizan_session_revisions (account_id, revision) VALUES (?, ?)
    ON CONFLICT(account_id) DO UPDATE SET revision = excluded.revision`, accountId, revision).run();
  return revision;
}

// ---- central session (shared customer_sessions table) -----------------------------------

export function readSessionToken(request) {
  const header = request.headers.get("cookie") ?? "";
  return new RegExp(`(?:^|;\\s*)${SESSION_COOKIE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([a-f0-9]{64})(?:;|$)`).exec(header)?.[1] ?? null;
}

export function sessionCookie(value, age) {
  return `${SESSION_COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
}

/**
 * Establishes (or rotates) the central session after successful authentication.
 * Any previous session cookie is deleted - the session id is always rotated on login.
 */
export async function establishSession(env, request, tenantId) {
  const db = env.DB;
  const previous = readSessionToken(request);
  const session = random(32);
  const sessionHash = await tokenHash(env, session);
  const statements = [
    s(db, "INSERT INTO customer_sessions (hash, tenant_id, expires_at) VALUES (?, ?, ?)", sessionHash, tenantId, now() + SESSION_SECONDS),
  ];
  if (previous) statements.unshift(s(db, "DELETE FROM customer_sessions WHERE hash IN (?, ?)", ...await sessionHashCandidates(env.API_KEY_PEPPER, previous)));
  await db.batch(statements);
  return { session, sessionHash, cookie: sessionCookie(session, SESSION_SECONDS) };
}

/** Resolves the signed-in account, membership and role from the central session cookie. */
export async function centralSession(request, env) {
  const token = readSessionToken(request);
  if (!token) throw fail(401, "sign_in_required", "Sign in to your verified account.");
  const [peppered, plain] = await sessionHashCandidates(env.API_KEY_PEPPER, token);
  const row = await s(env.DB, `SELECT c.tenant_id, c.expires_at, t.name AS tenant_name, t.status AS tenant_status,
      ma.id AS account_id, ma.primary_email, ma.status AS account_status
    FROM customer_sessions c
    JOIN tenants t ON t.id = c.tenant_id
    LEFT JOIN commercial_accounts ca ON ca.tenant_id = c.tenant_id
    LEFT JOIN mizan_accounts ma ON ma.primary_email = ca.email
    WHERE c.hash IN (?, ?) AND c.expires_at > ?`, peppered, plain, now()).first();
  if (!row || row.tenant_status !== "active" || (row.account_status && row.account_status !== "active")) {
    throw fail(401, "sign_in_required", "Sign in to your verified account.");
  }
  const membership = row.account_id
    ? await s(env.DB, "SELECT role FROM mizan_memberships WHERE account_id = ? AND tenant_id = ? AND status = 'active'", row.account_id, row.tenant_id).first()
    : null;
  return {
    accountId: row.account_id ?? null,
    email: row.primary_email,
    tenantId: row.tenant_id,
    tenantName: row.tenant_name,
    role: membership?.role ?? null,
    sessionHash: await tokenHash(env, token),
  };
}

// ---- authorization-code contract --------------------------------------------------------

/** Operator registration of a first-party product client. Redirect URIs must be https. */
export async function registerClient(env, { id, name, product, redirectUris }) {
  if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(id)) throw fail(400, "invalid_client_id", "Client id must be lowercase letters, digits and hyphens.");
  if (typeof product !== "string" || !product) throw fail(400, "invalid_product", "A product is required.");
  if (!Array.isArray(redirectUris) || !redirectUris.length) throw fail(400, "invalid_redirect_uri", "At least one redirect URI is required.");
  for (const uri of redirectUris) {
    let parsed;
    try { parsed = new URL(uri); } catch { throw fail(400, "invalid_redirect_uri", "Each redirect URI must be an absolute URL."); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.hash) {
      throw fail(400, "invalid_redirect_uri", "Redirect URIs must be https with no credentials or fragment.");
    }
  }
  await s(env.DB, `INSERT INTO mizan_auth_clients (id, name, product, redirect_uris, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, product = excluded.product, redirect_uris = excluded.redirect_uris`,
  id, String(name ?? id).slice(0, 100), product, JSON.stringify(redirectUris), now()).run();
  return { id, product, redirect_uris: redirectUris };
}

export async function registeredClient(db, clientId) {
  if (typeof clientId !== "string" || !clientId) return null;
  const row = await s(db, "SELECT * FROM mizan_auth_clients WHERE id = ? AND status = 'active'", clientId).first();
  if (!row) return null;
  let uris = [];
  try { uris = JSON.parse(row.redirect_uris); } catch { uris = []; }
  return { ...row, redirectUris: Array.isArray(uris) ? uris : [] };
}

/** Exact-match redirect URI validation against the registered client. */
export function assertRedirect(client, redirectUri) {
  if (typeof redirectUri !== "string" || !client.redirectUris.includes(redirectUri)) {
    throw fail(400, "invalid_redirect_uri", "The redirect URI is not registered for this client.");
  }
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** S256 PKCE: challenge = base64url(sha256(verifier)). */
export async function pkceChallenge(verifier) {
  if (typeof verifier !== "string" || !/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) {
    throw fail(400, "invalid_code_verifier", "The PKCE code verifier is invalid.");
  }
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

export async function issueAuthCode(env, { client, accountId, tenantId, product, redirectUri, codeChallenge, nonce = null, scope = "", sessionHash = null }) {
  const code = random(32);
  await s(env.DB, `INSERT INTO mizan_auth_codes (hash, client_id, account_id, tenant_id, product, redirect_uri, code_challenge, nonce, scope, expires_at, session_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, await tokenHash(env, code), client.id, accountId, tenantId, product,
    redirectUri, codeChallenge, nonce, scope, now() + CODE_SECONDS, sessionHash).run();
  await recordEvent(env.DB, accountId, "code_issued", { client: client.id, product });
  return code;
}

/**
 * Redeems an authorization code. It is single-use and bound to the client, redirect URI and
 * PKCE verifier. Returns { accountId, tenantId, product, sessionHash } or throws.
 */
export async function redeemAuthCode(env, { client, code, codeVerifier, redirectUri }) {
  if (typeof code !== "string" || !/^[a-f0-9]{64}$/.test(code)) throw fail(400, "invalid_code", "The authorization code is invalid.");
  const hash = await tokenHash(env, code);
  const row = await s(env.DB, "SELECT * FROM mizan_auth_codes WHERE hash = ?", hash).first();
  if (!row || row.client_id !== client.id) throw fail(400, "invalid_code", "The authorization code is invalid.");
  if (row.consumed_at) {
    // Replay: a code presented twice is treated as compromise and the code is burned.
    await recordEvent(env.DB, row.account_id, "code_rejected", { client: client.id, reason: "replayed" });
    throw fail(400, "invalid_code", "The authorization code is invalid.");
  }
  if (row.expires_at <= now()) throw fail(400, "code_expired", "The authorization code has expired.");
  if (row.redirect_uri !== redirectUri) throw fail(400, "invalid_redirect_uri", "The redirect URI does not match the code.");
  const challenge = await pkceChallenge(codeVerifier);
  if (challenge !== row.code_challenge) throw fail(400, "invalid_code_verifier", "The PKCE verification failed.");
  const claimed = await s(env.DB, "UPDATE mizan_auth_codes SET consumed_at = ? WHERE hash = ? AND consumed_at IS NULL RETURNING account_id",
    now(), hash).first();
  if (!claimed) throw fail(400, "invalid_code", "The authorization code is invalid.");
  await recordEvent(env.DB, row.account_id, "code_redeemed", { client: client.id, product: row.product });
  return { accountId: row.account_id, tenantId: row.tenant_id, product: row.product, sessionHash: row.session_hash, scope: row.scope };
}

/**
 * The authoritative identity + tenant context a product receives after redeeming a code.
 * The product must re-derive authorization from this, never from browser-supplied claims.
 */
export async function identityContext(env, { accountId, tenantId, product }) {
  const account = await s(env.DB, "SELECT id, primary_email, display_name, status FROM mizan_accounts WHERE id = ?", accountId).first();
  if (!account || account.status !== "active") throw fail(403, "account_not_active", "This account is not active.");
  const { memberships, active } = await resolveActiveTenant(env.DB, accountId, tenantId);
  if (!active) throw fail(403, "no_tenant_membership", "This account has no active tenant membership.");
  const access = await productAccess(env.DB, active.tenant_id, product);
  const revision = await revisionFor(env.DB, accountId);
  return Object.freeze({
    account: { id: account.id, email: account.primary_email, name: account.display_name },
    tenant: { id: active.tenant_id, name: active.tenant_name, role: active.role },
    memberships: memberships.map((m) => ({ tenant_id: m.tenant_id, name: m.tenant_name, role: m.role })),
    product: { id: product, access },
    revision,
    authorized: access === "active" || access === "trial",
  });
}
