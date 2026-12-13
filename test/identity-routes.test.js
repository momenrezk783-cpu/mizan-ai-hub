import test from "node:test";
import assert from "node:assert/strict";
import { previewRuntime } from "../scripts/preview-runtime.mjs";
import { resolveAccount, resolveActiveTenant, issueAuthCode, pkceChallenge, tokenHash, registeredClient } from "../src/identity/auth.js";

// HTTP surface of the central auth contract, over the real Worker + D1. Google is not called:
// accounts and codes are seeded directly through the identity service.

const verifier = "w".repeat(64);
const identity = (overrides = {}) => ({ provider: "google", subject: "sub-http", email: "http@example.com", emailVerified: true, displayName: "HTTP", picture: null, ...overrides });

async function freshPreview(t) {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  return preview;
}
const call = (preview, path, init = {}) => preview.runtime.dispatchFetch(preview.origin + path, init);
// /auth/* browser routes are only mounted when the deployment is managed.
const managedFetch = (preview, path) => preview.runtime.dispatchFetch(preview.origin + path, { headers: {} });
const cookieFrom = (response) => (response.headers.get("set-cookie") ?? "").split(";")[0];

async function signIn(preview) {
  const env = { ...preview.bindings, DB: preview.db };
  const { accountId } = await resolveAccount(env, identity());
  const { active } = await resolveActiveTenant(preview.db, accountId);
  const session = "a".repeat(64);
  await preview.db.prepare("INSERT INTO customer_sessions (hash, tenant_id, expires_at) VALUES (?, ?, unixepoch() + 3600)")
    .bind(await tokenHash(env, session), active.tenant_id).run();
  return { env, accountId, tenantId: active.tenant_id, cookie: "__Host-mizan-hub=" + session };
}

test("GET /v1/auth/session requires a session and never leaks a token", async (t) => {
  const preview = await freshPreview(t);
  const anonymous = await call(preview, "/v1/auth/session");
  assert.equal(anonymous.status, 401);
  const text = await anonymous.text();
  assert.ok(!text.includes(preview.bindings.ADMIN_TOKEN));
});

test("GET /v1/auth/session returns account, tenant, role and product access for a signed-in user", async (t) => {
  const preview = await freshPreview(t);
  const { cookie } = await signIn(preview);
  const response = await call(preview, "/v1/auth/session", { headers: { cookie } });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.account.email, "http@example.com");
  assert.equal(body.tenant.role, "owner");
  assert.equal(body.product.access, "none");
  assert.equal(body.authorized, false);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("GET /v1/auth/memberships lists the account's tenants", async (t) => {
  const preview = await freshPreview(t);
  const { cookie, tenantId } = await signIn(preview);
  const response = await call(preview, "/v1/auth/memberships", { headers: { cookie } });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.active_tenant_id, tenantId);
  assert.equal(body.memberships.length, 1);
});

test("POST /v1/auth/tenant switches only to a tenant the account belongs to", async (t) => {
  const preview = await freshPreview(t);
  const { cookie, accountId } = await signIn(preview);
  await preview.db.batch([
    preview.db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES ('ten_second', 'second', 'Second', 's@example.com')"),
    preview.db.prepare("INSERT INTO commercial_accounts (email, tenant_id, locale, verified_at) VALUES ('s@example.com', 'ten_second', 'en', unixepoch())"),
    preview.db.prepare("INSERT INTO mizan_memberships (account_id, tenant_id, role, status, created_at, updated_at) VALUES (?, 'ten_second', 'admin', 'active', unixepoch(), unixepoch())").bind(accountId),
    preview.db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES ('ten_foreign', 'foreign', 'Foreign', 'f@example.com')"),
  ]);
  // A tenant the account is not a member of is refused, whatever the client claims.
  const denied = await call(preview, "/v1/auth/tenant", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ tenant_id: "ten_foreign" }) });
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, "not_a_member");
  // A tenant the account belongs to switches the active tenant and rotates the session.
  const ok = await call(preview, "/v1/auth/tenant", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ tenant_id: "ten_second" }) });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).active_tenant_id, "ten_second");
  assert.match(ok.headers.get("set-cookie"), /HttpOnly/);
  assert.ok(cookieFrom(ok));
});

test("POST /v1/auth/logout invalidates the session server-side", async (t) => {
  const preview = await freshPreview(t);
  const { cookie } = await signIn(preview);
  const response = await call(preview, "/v1/auth/logout", { method: "POST", headers: { cookie } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
  // The same cookie no longer authenticates.
  const after = await call(preview, "/v1/auth/session", { headers: { cookie } });
  assert.equal(after.status, 401);
});

test("POST /v1/auth/revoke rotates the revision and clears the session", async (t) => {
  const preview = await freshPreview(t);
  const { cookie } = await signIn(preview);
  const response = await call(preview, "/v1/auth/revoke", { method: "POST", headers: { cookie } });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.revoked, true);
  assert.ok(body.revision);
  const row = await preview.db.prepare("SELECT revision FROM mizan_session_revisions LIMIT 1").first();
  assert.equal(row.revision, body.revision);
});

test("POST /v1/auth/token redeems a code for verified identity and tenant context", async (t) => {
  const preview = await freshPreview(t);
  const { env, accountId, tenantId } = await signIn(preview);
  await preview.db.prepare("INSERT INTO mizan_auth_clients (id, name, product, redirect_uris, created_at) VALUES ('voice', 'Voice', 'voice', ?, unixepoch())")
    .bind(JSON.stringify(["https://voice.example/cb"])).run();
  const client = await registeredClient(preview.db, "voice");
  const code = await issueAuthCode(env, { client, accountId, tenantId, product: "voice", redirectUri: "https://voice.example/cb", codeChallenge: await pkceChallenge(verifier) });
  const response = await call(preview, "/v1/auth/token", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: "voice", code, code_verifier: verifier, redirect_uri: "https://voice.example/cb" }),
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tenant.id, tenantId);
  assert.equal(body.account.email, "http@example.com");
  assert.equal(body.product.id, "voice");
  // The response never carries a Google token or secret.
  const serialized = JSON.stringify(body);
  assert.ok(!/id_token|access_token|client_secret|refresh_token/.test(serialized));
});

test("POST /v1/auth/token rejects an unknown client, wrong redirect and replay", async (t) => {
  const preview = await freshPreview(t);
  const { env, accountId, tenantId } = await signIn(preview);
  await preview.db.prepare("INSERT INTO mizan_auth_clients (id, name, product, redirect_uris, created_at) VALUES ('voice', 'Voice', 'voice', ?, unixepoch())")
    .bind(JSON.stringify(["https://voice.example/cb"])).run();
  const client = await registeredClient(preview.db, "voice");
  const code = await issueAuthCode(env, { client, accountId, tenantId, product: "voice", redirectUri: "https://voice.example/cb", codeChallenge: await pkceChallenge(verifier) });
  const post = (body) => call(preview, "/v1/auth/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  assert.equal((await post({ client_id: "ghost", code, code_verifier: verifier, redirect_uri: "https://voice.example/cb" })).status, 401);
  assert.equal((await post({ client_id: "voice", code, code_verifier: verifier, redirect_uri: "https://evil.example/cb" })).status, 400);
  assert.equal((await post({ client_id: "voice", code, code_verifier: verifier, redirect_uri: "https://voice.example/cb" })).status, 200);
  assert.equal((await post({ client_id: "voice", code, code_verifier: verifier, redirect_uri: "https://voice.example/cb" })).status, 400);
});

test("GET /auth/google/start refuses an unregistered redirect without calling Google", async (t) => {
  // /auth/* browser routes are only mounted when the deployment is managed.
  const preview = await previewRuntime({ bindings: { COMMERCIAL_MODE: "early-access" } });
  t.after(() => preview.runtime.dispose());
  const response = await call(preview, "/auth/google/start?client_id=voice&redirect_uri=https://evil.example/cb&code_challenge=" + "A".repeat(43));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_client");
});

test("GET /auth/google/start fails closed when Google is not configured", async (t) => {
  const preview = await previewRuntime({ bindings: { COMMERCIAL_MODE: "early-access" } });
  t.after(() => preview.runtime.dispose());
  // No GOOGLE_* bindings in the preview environment.
  const response = await call(preview, "/auth/google/start");
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error.code, "google_unavailable");
  assert.ok(!/secret/i.test(JSON.stringify(body)));
});

test("the auth responses never echo the Google client secret", async (t) => {
  const preview = await freshPreview(t);
  const { cookie } = await signIn(preview);
  for (const path of ["/v1/auth/session", "/v1/auth/memberships"]) {
    const response = await call(preview, path, { headers: { cookie } });
    const text = await response.text();
    assert.ok(!text.includes("GOOGLE_CLIENT_SECRET"));
    assert.ok(!text.includes(preview.bindings.API_KEY_PEPPER));
  }
});

test("auth-client registration is admin-only, validates redirects and lists clients", async (t) => {
  const preview = await freshPreview(t);
  const admin = { authorization: "Bearer " + preview.bindings.ADMIN_TOKEN, "content-type": "application/json" };
  // Anonymous is refused.
  assert.equal((await call(preview, "/v1/admin/auth-clients")).status, 401);
  // Non-https redirect is rejected.
  const bad = await call(preview, "/v1/admin/auth-clients", { method: "POST", headers: admin, body: JSON.stringify({ id: "voice", product: "voice", redirect_uris: ["http://voice.example/cb"] }) });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "invalid_redirect_uri");
  // A valid registration succeeds and is listed without any secret.
  const ok = await call(preview, "/v1/admin/auth-clients", { method: "POST", headers: admin, body: JSON.stringify({ id: "voice", name: "Voice", product: "voice", redirect_uris: ["https://voice.example/cb"] }) });
  assert.equal(ok.status, 200);
  const list = await call(preview, "/v1/admin/auth-clients", { headers: { authorization: "Bearer " + preview.bindings.ADMIN_TOKEN } });
  const body = await list.json();
  assert.deepEqual(body.clients.map((c) => c.id), ["voice"]);
  assert.ok(!JSON.stringify(body).includes("secret"));
});
