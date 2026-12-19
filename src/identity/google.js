// Google OpenID Connect (Authorization Code flow).
//
// Google is only the external identity provider: this module proves who the browser user is.
// It never decides tenant, role, product access or Mizan authorization - google.js returns a
// verified external identity and auth.js makes every Mizan decision from it.
//
// Security properties:
//   - The ID token is verified as a signed JWT (RS256) against Google's published JWKS:
//     signature, issuer, audience, expiration and nonce are all checked, and the email must
//     be present and verified. An unverified email is never accepted as identity.
//   - The stable "sub" claim is the external identity key; email is a claim, not a key.
//   - The client secret and Google tokens never leave the server and are never logged.

import { fail } from "../lib/http.js";

const AUTHORIZE_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
export const GOOGLE_ISSUERS = Object.freeze(["https://accounts.google.com", "accounts.google.com"]);

const text = (value) => new TextEncoder().encode(value);
const decode = (bytes) => new TextDecoder().decode(bytes);

function base64urlToBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64urlToJson(value) {
  return JSON.parse(decode(base64urlToBytes(value)));
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Reads and validates the Google OIDC configuration, or throws a misconfigured error. */
export function googleConfig(env) {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  const redirectUri = env.GOOGLE_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw fail(503, "google_unavailable", "Google sign-in is not configured on this deployment.");
  }
  return { clientId, clientSecret, redirectUri };
}

/** Builds the Google authorization URL. `state`, `nonce` and a PKCE challenge are required. */
export function authorizationUrl({ clientId, redirectUri, state, nonce, codeChallenge, loginHint = null }) {
  const url = new URL(AUTHORIZE_ENDPOINT);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  if (loginHint) url.searchParams.set("login_hint", loginHint);
  return url.toString();
}

async function exchangeCode({ clientId, clientSecret, redirectUri, code, codeVerifier, fetcher }) {
  const response = await fetcher(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }).toString(),
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Object.assign(new Error("Google rejected the authorization code."), { code: "google_exchange_failed", status: response.status });
  let body;
  try { body = await response.json(); } catch { throw Object.assign(new Error("Google returned an unreadable token response."), { code: "google_exchange_failed", reason: "unreadable" }); }
  if (typeof body?.id_token !== "string") throw Object.assign(new Error("Google returned no ID token."), { code: "google_exchange_failed" });
  return body.id_token;
}

async function jwks(fetcher, url = JWKS_URL) {
  const response = await fetcher(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Object.assign(new Error("Google keys are unavailable."), { code: "google_keys_unavailable" });
  const body = await response.json();
  if (!Array.isArray(body?.keys)) throw Object.assign(new Error("Google keys are malformed."), { code: "google_keys_unavailable" });
  return body.keys;
}

function invalid(reason) {
  // A stable, non-enumerating reason: callers map it to one generic message.
  return Object.assign(new Error("The Google identity could not be verified."), { code: "google_token_invalid", reason });
}

/**
 * Verifies a Google ID token. Returns the verified claims or throws google_token_invalid.
 * `expectedNonce` must match the nonce stored with the login state.
 */
export async function verifyIdToken(idToken, { clientId, expectedNonce, fetcher = fetch, jwksUrl = JWKS_URL, now = nowSeconds }) {
  if (typeof idToken !== "string" || idToken.length > 8000) throw invalid("malformed");
  const parts = idToken.split(".");
  if (parts.length !== 3) throw invalid("malformed");
  const [headerB64, payloadB64, signatureB64] = parts;

  let header, payload;
  try {
    header = base64urlToJson(headerB64);
    payload = base64urlToJson(payloadB64);
  } catch { throw invalid("malformed"); }

  if (header.alg !== "RS256" || typeof header.kid !== "string") throw invalid("algorithm");
  // The claims are checked before any network call so a forged token fails fast and cheaply.
  if (!GOOGLE_ISSUERS.includes(payload.iss)) throw invalid("issuer");
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audience.includes(clientId)) throw invalid("audience");
  if (typeof payload.exp !== "number" || payload.exp <= now()) throw invalid("expired");
  if (typeof payload.iat !== "number" || payload.iat > now() + 300) throw invalid("issued_in_future");
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 255) throw invalid("subject");
  if (typeof expectedNonce !== "string" || payload.nonce !== expectedNonce) throw invalid("nonce");
  if (typeof payload.email !== "string" || !payload.email) throw invalid("email_missing");
  if (payload.email_verified !== true) throw invalid("email_unverified");

  const keys = await jwks(fetcher, jwksUrl);
  const jwk = keys.find((candidate) => candidate.kid === header.kid && candidate.kty === "RSA");
  if (!jwk) throw invalid("unknown_key");
  const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, base64urlToBytes(signatureB64), text(headerB64 + "." + payloadB64));
  if (!valid) throw invalid("signature");

  return Object.freeze({
    provider: "google",
    subject: payload.sub,
    email: String(payload.email).toLowerCase(),
    emailVerified: true,
    displayName: typeof payload.name === "string" ? payload.name.slice(0, 200) : null,
    picture: typeof payload.picture === "string" && payload.picture.startsWith("https://") ? payload.picture.slice(0, 500) : null,
    issuer: payload.iss,
    audience: payload.aud,
  });
}

/**
 * Completes the server-side authorization code exchange and returns the verified identity.
 * `codeVerifier` is the PKCE verifier that matches the challenge sent to Google.
 */
export async function exchangeAndVerify({ env, code, codeVerifier, nonce, fetcher = fetch, jwksUrl = JWKS_URL, tokenFetcher }) {
  const config = googleConfig(env);
  let idToken;
  try {
    idToken = await exchangeCode({ ...config, code, codeVerifier, fetcher: tokenFetcher ?? fetcher });
  } catch (error) {
    if (error && typeof error === "object" && typeof error.code !== "string") error.code = "google_exchange_unavailable";
    throw error;
  }
  try {
    return await verifyIdToken(idToken, { clientId: config.clientId, expectedNonce: nonce, fetcher, jwksUrl });
  } catch (error) {
    if (error && typeof error === "object" && typeof error.code !== "string") error.code = "google_verify_unavailable";
    throw error;
  }
}

/** Minimal JSON Web Key Set signing helper used only by tests. */
export async function __signForTest(payload, { kid = "test-key", privateKey, alg = "RS256" } = {}) {
  const header = base64url(text(JSON.stringify({ alg, kid, typ: "JWT" })));
  const body = base64url(text(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, text(header + "." + body));
  return header + "." + body + "." + base64url(new Uint8Array(signature));
}
