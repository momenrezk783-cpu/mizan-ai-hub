import { fail, json, requireEmail, requireString, optionalString, slugify } from "../lib/http.js";
import { bodyJson, commercialOrigin, fixture, hash, id, now, rate, s, sessionHashCandidates } from "./shared.js";
import { authenticate } from "../lib/auth.js";
import { sendMail, zohoReady } from "./zoho.js";

const COOKIE = "__Host-mizan-hub";
const SESSION_SECONDS = 30 * 24 * 3600;

export function sameOrigin(request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    throw fail(403, "invalid_origin", "Use the account page to perform this action.");
  }
}

const cookie = (value, age) =>
  `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

function sessionToken(request) {
  return new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9]{64})(?:;|$)`).exec(request.headers.get("cookie") ?? "")?.[1];
}

export async function accountSession(request, env) {
  const token = sessionToken(request);
  if (!token) throw fail(401, "sign_in_required", "Sign in to your verified account.");
  const [peppered, plain] = await sessionHashCandidates(env.API_KEY_PEPPER, token);
  const row = await s(env.DB, `SELECT t.id, t.name, a.email, a.locale, ma.id AS account_id
    FROM customer_sessions c JOIN commercial_accounts a ON a.tenant_id = c.tenant_id
    JOIN tenants t ON t.id = a.tenant_id
    LEFT JOIN mizan_accounts ma ON ma.primary_email = a.email
    WHERE c.hash IN (?, ?) AND c.expires_at > ? AND t.status = 'active'`, peppered, plain, now()).first();
  if (!row) throw fail(401, "sign_in_required", "Sign in to your verified account.");
  // Authentication succeeded; resolve the account's role in this tenant server-side. Role is
  // null for legacy email-only accounts with no membership row - never assumed to be privileged.
  const membership = row.account_id
    ? await s(env.DB, "SELECT role FROM mizan_memberships WHERE account_id = ? AND tenant_id = ? AND status = 'active'", row.account_id, row.id).first()
    : null;
  return { id: row.id, name: row.name, email: row.email, locale: row.locale, accountId: row.account_id ?? null, role: membership?.role ?? null };
}

export async function beginLogin({ request, env, url, execCtx }) {
  if (request.headers.has("origin")) sameOrigin(request);
  const db = env.DB;
  await rate(db, "login-ip:" + (request.headers.get("cf-connecting-ip") ?? "local"), 20, 900);
  const body = await bodyJson(request, 4096);
  const email = requireEmail(body);
  const name = optionalString(body, "name", "", 100) || email.split("@")[0].slice(0, 100);
  const locale = body.locale === "ar" ? "ar" : "en";
  await rate(db, "login-email:" + await hash(email), 3, 900);
  const targetOrigin = fixture(env) ? url.origin : commercialOrigin(env);
  if (!fixture(env) && (!zohoReady(env, "mail") || !targetOrigin)) {
    throw fail(503, "verification_unavailable", "Email verification is temporarily unavailable.");
  }
  const legacyKey = optionalString(body, "legacy_key", "", 100);
  let legacyKeyId = null;
  if (legacyKey) {
    const credentials = new Request(request.url, { headers: { authorization: "Bearer " + legacyKey } });
    const auth = await authenticate(credentials, env, execCtx);
    const tenant = await s(db, "SELECT email FROM tenants WHERE id = ?", auth.tenantId).first();
    if (tenant?.email.toLowerCase() !== email) throw fail(403, "legacy_email_mismatch", "The existing key and email must belong to the same account.");
    legacyKeyId = auth.keyId;
  }
  const token = id("") + id("");
  const digest = await hash(token);
  await s(db, `INSERT INTO login_challenges (hash, email, name, locale, expires_at, legacy_key_id)
    VALUES (?, ?, ?, ?, ?, ?)`, digest, email, name, locale, now() + 900, legacyKeyId).run();
  const link = new URL("/account", targetOrigin);
  link.searchParams.set("lang", locale);
  link.hash = "verify=" + token;
  if (fixture(env)) return json({ sent: true, fixture_verification_url: link.href }, { status: 202 });
  const subject = locale === "ar" ? "تأكيد بريدك الإلكتروني في ميزان" : "Verify your Mizan email";
  const content = locale === "ar" ? "افتح الرابط خلال ١٥ دقيقة لتأكيد بريدك وتسجيل الدخول." :
    "Open this link within 15 minutes to verify your email and sign in.";
  try {
    await sendMail(env, email, subject, content + "\n\n" + link.href);
  } catch {
    await s(db, "DELETE FROM login_challenges WHERE hash = ?", digest).run();
    throw fail(503, "verification_unavailable", "Email verification is temporarily unavailable.");
  }
  return json({ sent: true }, { status: 202 });
}

export async function verifyLogin({ request, env }) {
  sameOrigin(request);
  const db = env.DB;
  await rate(db, "verify-ip:" + (request.headers.get("cf-connecting-ip") ?? "local"), 30, 900);
  const token = requireString(await bodyJson(request, 4096), "token", { minLength: 64, maxLength: 64 });
  const challenge = await hash(token);
  const tenant = id("ten_");
  const session = id("") + id("");
  const sessionHash = await hash(session);
  const timestamp = now();
  const currentToken = sessionToken(request);
  const previousHashes = currentToken ? await sessionHashCandidates(env.API_KEY_PEPPER, currentToken) : ["", ""];
  const row = await s(db, "SELECT name FROM login_challenges WHERE hash = ? AND used_by IS NULL AND expires_at > ?",
    challenge, timestamp).first();
  if (!row) throw fail(400, "invalid_verification", "This link is invalid or expired. Request another.");
  const claimed = "SELECT * FROM login_challenges WHERE hash = ? AND used_by = ?";
  const verifiedTenant = `SELECT a.tenant_id FROM commercial_accounts a JOIN (${claimed}) c ON c.email = a.email
    WHERE c.legacy_key_id IS NULL OR EXISTS (
      SELECT 1 FROM api_keys k WHERE k.id = c.legacy_key_id AND k.tenant_id = a.tenant_id AND k.revoked_at IS NULL
    )`;
  const result = await db.batch([
    s(db, "UPDATE login_challenges SET used_by = ? WHERE hash = ? AND used_by IS NULL AND expires_at > ?",
      sessionHash, challenge, timestamp),
    s(db, `INSERT INTO tenants (id, slug, name, email)
      SELECT ?, ?, c.name, c.email FROM (${claimed}) c
      WHERE c.legacy_key_id IS NULL AND NOT EXISTS (SELECT 1 FROM commercial_accounts a WHERE a.email = c.email)`,
    tenant, slugify(row.name) + "-" + tenant.slice(-16), challenge, sessionHash),
    s(db, `INSERT OR IGNORE INTO commercial_accounts
      SELECT c.email, t.id, c.locale, ? FROM (${claimed}) c
      LEFT JOIN api_keys k ON k.id = c.legacy_key_id AND k.revoked_at IS NULL
      JOIN tenants t ON t.id = COALESCE(k.tenant_id, ?) AND t.status = 'active'
      WHERE lower(t.email) = c.email AND (c.legacy_key_id IS NULL OR k.id IS NOT NULL)`,
    timestamp, challenge, sessionHash, tenant),
    s(db, `INSERT OR IGNORE INTO credit_wallets (tenant_id) ${verifiedTenant}`, challenge, sessionHash),
    s(db, `INSERT INTO customer_sessions SELECT ?, t.id, ? FROM tenants t
      WHERE t.id IN (${verifiedTenant}) AND t.status = 'active'`,
    sessionHash, timestamp + SESSION_SECONDS, challenge, sessionHash),
    s(db, `DELETE FROM customer_sessions WHERE hash IN (?, ?)
      AND EXISTS (SELECT 1 FROM customer_sessions WHERE hash = ?)`, previousHashes[0], previousHashes[1], sessionHash),
    s(db, `INSERT OR IGNORE INTO commercial_jobs (id, tenant_id, kind, payload)
      SELECT 'contact:' || tenant_id, tenant_id, 'contact', '' FROM (${verifiedTenant})`, challenge, sessionHash),
  ]);
  if (!result[4].meta.changes) throw fail(400, "invalid_verification", "This link is invalid or expired. Request another.");
  return json({ verified: true }, { headers: { "set-cookie": cookie(session, SESSION_SECONDS) } });
}

export async function logout({ request, env }) {
  sameOrigin(request);
  const token = sessionToken(request);
  if (token) {
    const [peppered, plain] = await sessionHashCandidates(env.API_KEY_PEPPER, token);
    await s(env.DB, "DELETE FROM customer_sessions WHERE hash IN (?, ?)", peppered, plain).run();
  }
  return json({ signed_out: true }, { headers: { "set-cookie": cookie("", 0) } });
}
