import test from "node:test";
import assert from "node:assert/strict";
import { previewRuntime } from "../scripts/preview-runtime.mjs";
import {
  resolveAccount, membershipsFor, resolveActiveTenant, issueAuthCode, redeemAuthCode,
  identityContext, rotateRevision, revisionFor, tokenHash, pkceChallenge, registeredClient,
} from "../src/identity/auth.js";

// Real D1 (migrated), no network. Google has already been verified by the time resolveAccount
// runs, so these tests feed it verified identities directly.

async function freshEnv(t, bindings = {}) {
  const preview = await previewRuntime({ bindings });
  t.after(() => preview.runtime.dispose());
  return { env: { ...preview.bindings, DB: preview.db }, db: preview.db };
}

const identity = (overrides = {}) => ({ provider: "google", subject: "sub-1", email: "user@example.com", emailVerified: true, displayName: "User", picture: null, ...overrides });

const verifier = "v".repeat(64); // 43-128 chars of the allowed set

async function registerClient(db, { id = "voice", product = "voice", redirects = ["https://voice.example/auth/callback"], secret = null, pepper = "pepper" } = {}) {
  const secretHash = secret ? await tokenHash({ API_KEY_PEPPER: pepper }, secret) : null;
  await db.prepare("INSERT INTO mizan_auth_clients (id, name, product, redirect_uris, secret_hash, created_at) VALUES (?, ?, ?, ?, ?, unixepoch())")
    .bind(id, id, product, JSON.stringify(redirects), secretHash).run();
}

test("a first Google sign-in creates one account, identity and owner membership", async (t) => {
  const { env, db } = await freshEnv(t);
  const result = await resolveAccount(env, identity());
  assert.equal(result.created, true);
  const accounts = await db.prepare("SELECT COUNT(*) AS n FROM mizan_accounts").first();
  assert.equal(accounts.n, 1);
  const memberships = await membershipsFor(db, result.accountId);
  assert.equal(memberships.length, 1);
  assert.equal(memberships[0].role, "owner");
});

test("a returning sign-in resolves the same account and does not duplicate it", async (t) => {
  const { env, db } = await freshEnv(t);
  const first = await resolveAccount(env, identity());
  const second = await resolveAccount(env, identity({ displayName: "Renamed" }));
  assert.equal(second.accountId, first.accountId);
  assert.equal(second.returning ?? second.created, false);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM mizan_identities").first()).n, 1);
});

test("a second Google account with the same email cannot take over the first", async (t) => {
  const { env } = await freshEnv(t);
  const first = await resolveAccount(env, identity({ subject: "sub-owner" }));
  // Same verified email, different Google subject -> must be refused, not linked.
  await assert.rejects(resolveAccount(env, identity({ subject: "sub-attacker" })), (e) => e.code === "identity_conflict");
  // The original identity still owns the account.
  const again = await resolveAccount(env, identity({ subject: "sub-owner" }));
  assert.equal(again.accountId, first.accountId);
});

test("a pre-existing email account is linked on first Google sign-in and keeps its tenant", async (t) => {
  const { env, db } = await freshEnv(t);
  await db.batch([
    db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES ('ten_legacy', 'legacy', 'Legacy', 'legacy@example.com')"),
    db.prepare("INSERT INTO commercial_accounts (email, tenant_id, locale, verified_at) VALUES ('legacy@example.com', 'ten_legacy', 'en', unixepoch())"),
    db.prepare("INSERT INTO credit_wallets (tenant_id) VALUES ('ten_legacy')"),
  ]);
  const result = await resolveAccount(env, identity({ subject: "sub-legacy", email: "legacy@example.com" }));
  assert.equal(result.linked, true);
  const memberships = await membershipsFor(db, result.accountId);
  assert.deepEqual(memberships.map((m) => m.tenant_id), ["ten_legacy"]);
});

test("a suspended account cannot authenticate", async (t) => {
  const { env, db } = await freshEnv(t);
  const { accountId } = await resolveAccount(env, identity());
  await db.prepare("UPDATE mizan_accounts SET status = 'suspended' WHERE id = ?").bind(accountId).run();
  await assert.rejects(resolveAccount(env, identity()), (e) => e.code === "account_not_active");
});

test("multiple tenant memberships resolve independently and a non-member tenant is refused", async (t) => {
  const { env, db } = await freshEnv(t);
  const { accountId } = await resolveAccount(env, identity());
  await db.batch([
    db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES ('ten_b', 'b', 'B', 'b@example.com')"),
    db.prepare("INSERT INTO mizan_memberships (account_id, tenant_id, role, status, created_at, updated_at) VALUES (?, 'ten_b', 'admin', 'active', unixepoch(), unixepoch())").bind(accountId),
  ]);
  const memberships = await membershipsFor(db, accountId);
  assert.equal(memberships.length, 2);
  const active = await resolveActiveTenant(db, accountId, "ten_b");
  assert.equal(active.active.role, "admin");
  await assert.rejects(resolveActiveTenant(db, accountId, "ten_not_mine"), (e) => e.code === "not_a_member");
});

test("a client-supplied tenant id is not trusted without membership", async (t) => {
  const { env, db } = await freshEnv(t);
  const { accountId } = await resolveAccount(env, identity());
  await db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES ('ten_other', 'other', 'Other', 'o@example.com')").run();
  await assert.rejects(resolveActiveTenant(db, accountId, "ten_other"), (e) => e.status === 403);
});

test("product access is separate from authentication and defaults to none", async (t) => {
  const { env, db } = await freshEnv(t);
  const { accountId } = await resolveAccount(env, identity());
  const { active } = await resolveActiveTenant(db, accountId);
  const context = await identityContext(env, { accountId, tenantId: active.tenant_id, product: "voice" });
  assert.equal(context.product.access, "none");
  assert.equal(context.authorized, false);
  // Signing in is not access. Granting an entitlement flips it, without touching identity.
  await db.prepare("INSERT INTO mizan_product_access (tenant_id, product, status, updated_at) VALUES (?, 'voice', 'active', unixepoch())").bind(active.tenant_id).run();
  const granted = await identityContext(env, { accountId, tenantId: active.tenant_id, product: "voice" });
  assert.equal(granted.authorized, true);
});

test("an authorization code is single-use, client-bound, PKCE-checked and short-lived", async (t) => {
  const { env, db } = await freshEnv(t);
  await registerClient(db);
  const client = await registeredClient(db, "voice");
  const { accountId } = await resolveAccount(env, identity());
  const { active } = await resolveActiveTenant(db, accountId);
  const challenge = await pkceChallenge(verifier);
  const code = await issueAuthCode(env, { client, accountId, tenantId: active.tenant_id, product: "voice", redirectUri: client.redirectUris[0], codeChallenge: challenge });

  // Wrong verifier is rejected.
  await assert.rejects(redeemAuthCode(env, { client, code, codeVerifier: "x".repeat(64), redirectUri: client.redirectUris[0] }), (e) => e.code === "invalid_code_verifier");
  // Wrong redirect is rejected.
  await assert.rejects(redeemAuthCode(env, { client, code, codeVerifier: verifier, redirectUri: "https://evil.example/cb" }), (e) => e.code === "invalid_redirect_uri");
  // Correct redemption succeeds once.
  const redeemed = await redeemAuthCode(env, { client, code, codeVerifier: verifier, redirectUri: client.redirectUris[0] });
  assert.equal(redeemed.accountId, accountId);
  // Replay is rejected.
  await assert.rejects(redeemAuthCode(env, { client, code, codeVerifier: verifier, redirectUri: client.redirectUris[0] }), (e) => e.code === "invalid_code");
});

test("an authorization code from one client cannot be redeemed by another", async (t) => {
  const { env, db } = await freshEnv(t);
  await registerClient(db, { id: "voice", product: "voice" });
  await registerClient(db, { id: "other", product: "other" });
  const voice = await registeredClient(db, "voice");
  const other = await registeredClient(db, "other");
  const { accountId } = await resolveAccount(env, identity());
  const { active } = await resolveActiveTenant(db, accountId);
  const code = await issueAuthCode(env, { client: voice, accountId, tenantId: active.tenant_id, product: "voice", redirectUri: voice.redirectUris[0], codeChallenge: await pkceChallenge(verifier) });
  await assert.rejects(redeemAuthCode(env, { client: other, code, codeVerifier: verifier, redirectUri: voice.redirectUris[0] }), (e) => e.code === "invalid_code");
});

test("an expired authorization code is rejected", async (t) => {
  const { env, db } = await freshEnv(t);
  await registerClient(db);
  const client = await registeredClient(db, "voice");
  const { accountId } = await resolveAccount(env, identity());
  const { active } = await resolveActiveTenant(db, accountId);
  const code = await issueAuthCode(env, { client, accountId, tenantId: active.tenant_id, product: "voice", redirectUri: client.redirectUris[0], codeChallenge: await pkceChallenge(verifier) });
  await db.prepare("UPDATE mizan_auth_codes SET expires_at = unixepoch() - 1").run();
  await assert.rejects(redeemAuthCode(env, { client, code, codeVerifier: verifier, redirectUri: client.redirectUris[0] }), (e) => e.code === "code_expired");
});

test("the authorization code is stored only as a pepper-bound hash", async (t) => {
  const { env, db } = await freshEnv(t);
  await registerClient(db);
  const client = await registeredClient(db, "voice");
  const { accountId } = await resolveAccount(env, identity());
  const { active } = await resolveActiveTenant(db, accountId);
  const code = await issueAuthCode(env, { client, accountId, tenantId: active.tenant_id, product: "voice", redirectUri: client.redirectUris[0], codeChallenge: await pkceChallenge(verifier) });
  const stored = await db.prepare("SELECT hash FROM mizan_auth_codes").first();
  assert.notEqual(stored.hash, code);
  assert.equal(stored.hash, await tokenHash(env, code));
});

test("rotating the session revision invalidates every pinned product session", async (t) => {
  const { env, db } = await freshEnv(t);
  const { accountId } = await resolveAccount(env, identity());
  const before = await revisionFor(db, accountId);
  assert.ok(before);
  const after = await rotateRevision(db, accountId);
  assert.notEqual(after, before);
  assert.equal(await revisionFor(db, accountId), after);
});

test("identity context is scoped to the tenant and carries the revision products pin", async (t) => {
  const { env, db } = await freshEnv(t);
  const { accountId } = await resolveAccount(env, identity());
  const { active } = await resolveActiveTenant(db, accountId);
  const context = await identityContext(env, { accountId, tenantId: active.tenant_id, product: "ai-hub" });
  assert.equal(context.tenant.id, active.tenant_id);
  assert.equal(context.account.email, "user@example.com");
  assert.ok(context.revision);
  assert.equal(context.memberships.length, 1);
});
