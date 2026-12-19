// HTTP surface for central Mizan authentication.
//
// Two flows share one identity core:
//   1. Browser (first-party):  GET /auth/google/start -> Google -> GET /auth/google/callback
//      establishes the central Mizan session cookie on AI Hub.
//   2. Product (server-to-server): GET /auth/google/start?client_id=... issues, after Google
//      sign-in, a short-lived single-use authorization code; the product redeems it at
//      POST /v1/auth/token and gets verified identity + tenant context.
//
// Errors are deliberately uniform: an authentication failure never reveals whether an
// account, email or identity exists.

import { fail, json, readJson } from "../lib/http.js";
import { googleConfig, authorizationUrl, exchangeAndVerify } from "./google.js";
import {
  assertRedirect, centralSession, consumeLoginState, createLoginState, establishSession,
  identityContext, issueAuthCode, membershipsFor, pkceChallenge, redeemAuthCode, registeredClient,
  resolveAccount, resolveActiveTenant, rotateRevision, sessionCookie,
} from "./auth.js";

const origin = (request) => new URL(request.url).origin;
const genericAuthFailure = () => fail(401, "authentication_failed", "Google sign-in could not be completed.");
const isChallenge = (value) => typeof value === "string" && /^[A-Za-z0-9\-._~]{43}$/.test(value);

/** GET /auth/google/start[?client_id=&redirect_uri=&code_challenge=&state=] */
export async function googleStart({ request, env, url }) {
  const clientId = url.searchParams.get("client_id");
  const redirectUri = url.searchParams.get("redirect_uri");
  const codeChallenge = url.searchParams.get("code_challenge");
  const productState = url.searchParams.get("state");

  // Validate the caller before any configuration or network: an unregistered client or a
  // non-allowlisted redirect is refused regardless of Google configuration.
  // Product flow requires a registered client, an exact redirect and an S256 challenge.
  // The first-party browser flow (no client) just establishes the Hub session.
  let client = null;
  if (clientId || redirectUri) {
    client = await registeredClient(env.DB, clientId);
    if (!client) throw fail(400, "invalid_client", "Unknown client.");
    assertRedirect(client, redirectUri);
    if (!isChallenge(codeChallenge)) throw fail(400, "invalid_code_challenge", "A PKCE S256 code_challenge is required.");
  }
  const config = googleConfig(env);

  const login = await createLoginState(env, {
    clientId: client?.id ?? null, redirectUri: client ? redirectUri : null, product: client?.product ?? "ai-hub",
    productChallenge: client ? codeChallenge : null, productState: client ? (productState ?? "").slice(0, 512) : null,
  });
  const authorize = authorizationUrl({
    clientId: config.clientId,
    redirectUri: new URL(env.GOOGLE_REDIRECT_URI).toString(),
    state: login.state, nonce: login.nonce,
    codeChallenge: await pkceChallenge(login.googleVerifier),
  });
  return Response.redirect(authorize, 302);
}

/** GET /auth/google/callback?code=&state= */
export async function googleCallback({ request, env, url }) {
  googleConfig(env);
  const code = url.searchParams.get("code");
  const login = await consumeLoginState(env, url.searchParams.get("state"));
  if (!login || !code) throw genericAuthFailure();

  let identity;
  try {
    identity = await exchangeAndVerify({ env, code, codeVerifier: login.google_verifier, nonce: login.nonce });
  } catch (error) {
    // Fixed reason codes only: never the code, the token, the secret or the email.
    console.error("mizan-google-signin-failed", {
      code: typeof error?.code === "string" ? error.code : "unknown",
      reason: typeof error?.reason === "string" ? error.reason : "",
      name: typeof error?.name === "string" ? error.name.slice(0, 40) : "",
      status: Number.isInteger(error?.status) ? error.status : 0,
      cause: typeof error?.cause?.message === "string" ? error.cause.message.slice(0, 120) : "",
    });
    throw genericAuthFailure();
  }

  const resolved = await resolveAccount(env, identity);

  // Product flow: issue a client-bound, single-use code and hand it to the registered redirect.
  if (login.client_id && login.redirect_uri) {
    const client = await registeredClient(env.DB, login.client_id);
    if (!client) throw genericAuthFailure();
    assertRedirect(client, login.redirect_uri);
    const target = new URL(login.redirect_uri);
    const { active } = await resolveActiveTenant(env.DB, resolved.accountId, null);
    if (!active) {
      target.searchParams.set("error", "no_tenant_membership");
      if (login.product_state) target.searchParams.set("state", login.product_state);
      return Response.redirect(target.toString(), 302);
    }
    const issued = await issueAuthCode(env, {
      client, accountId: resolved.accountId, tenantId: active.tenant_id, product: client.product,
      redirectUri: login.redirect_uri, codeChallenge: login.product_challenge ?? "", nonce: login.nonce,
    });
    target.searchParams.set("code", issued);
    if (login.product_state) target.searchParams.set("state", login.product_state);
    return Response.redirect(target.toString(), 302);
  }

  // First-party browser flow: establish the central session and return to the account page.
  const { active } = await resolveActiveTenant(env.DB, resolved.accountId, null);
  if (!active) throw fail(403, "no_tenant_membership", "This account has no active tenant membership.");
  const session = await establishSession(env, request, active.tenant_id);
  return new Response(null, { status: 302, headers: { location: origin(request) + "/account", "set-cookie": session.cookie } });
}

/** GET /v1/auth/memberships - every tenant the signed-in account may act in. */
export async function membershipsRoute({ request, env }) {
  const session = await centralSession(request, env);
  if (!session.accountId) return json({ memberships: [{ tenant_id: session.tenantId, name: session.tenantName, role: session.role }], active_tenant_id: session.tenantId });
  const memberships = await membershipsFor(env.DB, session.accountId);
  return json({
    memberships: memberships.map((m) => ({ tenant_id: m.tenant_id, name: m.tenant_name, role: m.role })),
    active_tenant_id: session.tenantId,
  });
}

/** POST /v1/auth/token - server-to-server code redemption. */
export async function tokenRoute({ request, env }) {
  const body = await readJson(request);
  const client = await registeredClient(env.DB, body.client_id);
  if (!client) throw fail(401, "invalid_client", "Unknown client.");
  if (client.secret_hash) {
    const presented = typeof body.client_secret === "string" ? body.client_secret : "";
    const expected = client.secret_hash;
    if (!presented || presented.length !== expected.length || !timingSafeStringEqual(presented, expected)) {
      throw fail(401, "invalid_client", "Client authentication failed.");
    }
  }
  const redeemed = await redeemAuthCode(env, { client, code: body.code, codeVerifier: body.code_verifier, redirectUri: body.redirect_uri });
  const context = await identityContext(env, redeemed);
  return json({ token_type: "Bearer", ...context }, { headers: { "cache-control": "no-store" } });
}

/** GET /v1/auth/session[?product=] - who the central session is, with membership + product context. */
export async function sessionRoute({ request, env, url }) {
  const session = await centralSession(request, env);
  const product = url.searchParams.get("product") || "ai-hub";
  if (!session.accountId) {
    return json({ account: { email: session.email }, tenant: { id: session.tenantId, name: session.tenantName, role: session.role },
      memberships: [], product: { id: product, access: "none" }, authorized: false, revision: null }, { headers: { "cache-control": "no-store" } });
  }
  const context = await identityContext(env, { accountId: session.accountId, tenantId: session.tenantId, product });
  return json(context, { headers: { "cache-control": "no-store" } });
}

/** POST /v1/auth/tenant - switch the active tenant after re-checking membership. */
export async function switchTenantRoute({ request, env }) {
  const session = await centralSession(request, env);
  if (!session.accountId) throw fail(401, "sign_in_required", "Sign in to your verified account.");
  const body = await readJson(request);
  const { active } = await resolveActiveTenant(env.DB, session.accountId, body.tenant_id);
  if (!active) throw fail(403, "not_a_member", "You are not a member of that tenant.");
  const rotated = await establishSession(env, request, active.tenant_id);
  return json({ active_tenant_id: active.tenant_id, role: active.role }, { headers: { "set-cookie": rotated.cookie, "cache-control": "no-store" } });
}

/** POST /v1/auth/logout - invalidate this session and clear the cookie. */
export async function logoutRoute({ request, env }) {
  const session = await centralSession(request, env).catch(() => null);
  if (session?.sessionHash) await env.DB.prepare("DELETE FROM customer_sessions WHERE hash = ?").bind(session.sessionHash).run();
  return json({ signed_out: true }, { headers: { "set-cookie": sessionCookie("", 0), "cache-control": "no-store" } });
}

/** POST /v1/auth/revoke - rotate the account revision, invalidating every product session. */
export async function revokeRoute({ request, env }) {
  const session = await centralSession(request, env);
  if (!session.accountId) throw fail(401, "sign_in_required", "Sign in to your verified account.");
  const revision = await rotateRevision(env.DB, session.accountId);
  if (session.sessionHash) await env.DB.prepare("DELETE FROM customer_sessions WHERE hash = ?").bind(session.sessionHash).run();
  return json({ revoked: true, revision }, { headers: { "set-cookie": sessionCookie("", 0), "cache-control": "no-store" } });
}

function timingSafeStringEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
