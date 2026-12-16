import test from "node:test";
import assert from "node:assert/strict";
import { verifyIdToken, exchangeAndVerify, __signForTest, GOOGLE_ISSUERS } from "../src/identity/google.js";

// Google is mocked: a locally generated RSA key signs the ID tokens and a matching JWKS is
// served by a fake fetcher. No network, no real Google, no real email.

const keyPair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true, ["sign", "verify"],
);
const publicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
const CLIENT_ID = "client-123.apps.googleusercontent.com";
const KID = "test-kid";
const NOW = 1_800_000_000;

const jwksFetcher = async () => Response.json({ keys: [{ ...publicJwk, kid: KID, alg: "RS256", use: "sig" }] });

function claims(overrides = {}) {
  return {
    iss: "https://accounts.google.com", aud: CLIENT_ID, sub: "google-sub-1",
    email: "User@Example.com", email_verified: true, nonce: "nonce-abc",
    iat: NOW - 10, exp: NOW + 600, name: "Test User", ...overrides,
  };
}
const sign = (payload, opts = {}) => __signForTest(payload, { kid: KID, privateKey: keyPair.privateKey, ...opts });
const verify = (token, extra = {}) => verifyIdToken(token, {
  clientId: CLIENT_ID, expectedNonce: "nonce-abc", fetcher: jwksFetcher, now: () => NOW, ...extra,
});

test("a valid Google identity is accepted and normalized", async () => {
  const identity = await verify(await sign(claims()));
  // The provider is part of the verified identity: account resolution keys on (provider, subject).
  assert.equal(identity.provider, "google");
  assert.equal(identity.subject, "google-sub-1");
  assert.equal(identity.email, "user@example.com");
  assert.equal(identity.emailVerified, true);
  assert.ok(GOOGLE_ISSUERS.includes(identity.issuer));
});

test("a tampered signature is rejected", async () => {
  const [h, p] = (await sign(claims())).split(".");
  const forged = h + "." + p + "." + "A".repeat(342);
  await assert.rejects(verify(forged), (e) => e.code === "google_token_invalid" && e.reason === "signature");
});

test("a token signed by a different key is rejected", async () => {
  const other = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["sign", "verify"],
  );
  const token = await __signForTest(claims(), { kid: KID, privateKey: other.privateKey });
  await assert.rejects(verify(token), (e) => e.reason === "signature");
});

test("a wrong issuer is rejected", async () => {
  await assert.rejects(verify(await sign(claims({ iss: "https://evil.example" }))), (e) => e.reason === "issuer");
});

test("a wrong audience is rejected", async () => {
  await assert.rejects(verify(await sign(claims({ aud: "someone-else" }))), (e) => e.reason === "audience");
});

test("an expired token is rejected", async () => {
  await assert.rejects(verify(await sign(claims({ exp: NOW - 1 }))), (e) => e.reason === "expired");
});

test("a mismatched nonce is rejected", async () => {
  await assert.rejects(verify(await sign(claims({ nonce: "different" }))), (e) => e.reason === "nonce");
});

test("an unverified email is rejected even when present", async () => {
  await assert.rejects(verify(await sign(claims({ email_verified: false }))), (e) => e.reason === "email_unverified");
  await assert.rejects(verify(await sign(claims({ email_verified: undefined }))), (e) => e.reason === "email_unverified");
});

test("a missing email is rejected", async () => {
  await assert.rejects(verify(await sign(claims({ email: undefined }))), (e) => e.reason === "email_missing");
});

test("a non-RS256 algorithm is rejected before any key lookup", async () => {
  await assert.rejects(verify(await sign(claims(), { alg: "none" })), (e) => e.reason === "algorithm");
});

test("a malformed token is rejected", async () => {
  await assert.rejects(verify("not-a-jwt"), (e) => e.reason === "malformed");
});

test("exchangeAndVerify performs the code exchange then verifies the returned ID token", async () => {
  const env = { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: "secret", GOOGLE_REDIRECT_URI: "https://hub.example/auth/google/callback" };
  // exchangeAndVerify verifies with the real clock, so this token must be valid now.
  const live = Math.floor(Date.now() / 1000);
  const idToken = await sign(claims({ iat: live - 10, exp: live + 600 }));
  const tokenFetcher = async (url, init) => {
    assert.match(url, /oauth2\.googleapis\.com\/token/);
    const body = new URLSearchParams(init.body);
    assert.equal(body.get("grant_type"), "authorization_code");
    assert.equal(body.get("code"), "auth-code");
    assert.equal(body.get("code_verifier"), "verifier");
    assert.equal(body.get("client_secret"), "secret");
    return Response.json({ id_token: idToken });
  };
  const identity = await exchangeAndVerify({ env, code: "auth-code", codeVerifier: "verifier", nonce: "nonce-abc", tokenFetcher, fetcher: jwksFetcher });
  assert.equal(identity.subject, "google-sub-1");
});

test("exchangeAndVerify fails closed when Google rejects the code", async () => {
  const env = { GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: "secret", GOOGLE_REDIRECT_URI: "https://hub.example/auth/google/callback" };
  const tokenFetcher = async () => new Response("", { status: 400 });
  await assert.rejects(exchangeAndVerify({ env, code: "bad", codeVerifier: "v", nonce: "n", tokenFetcher, fetcher: jwksFetcher }),
    (e) => e.code === "google_exchange_failed");
});

test("exchangeAndVerify reports missing configuration without leaking the secret", async () => {
  await assert.rejects(exchangeAndVerify({ env: {}, code: "c", codeVerifier: "v", nonce: "n", fetcher: jwksFetcher }),
    (e) => e.code === "google_unavailable" && !/secret/i.test(e.message));
});
