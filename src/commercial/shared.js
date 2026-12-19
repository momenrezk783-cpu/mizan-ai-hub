import { fail, readJson } from "../lib/http.js";

export const id = (prefix) => prefix + crypto.randomUUID().replaceAll("-", "");
export const now = () => Math.floor(Date.now() / 1000);
export const fixture = (env) => env.ENVIRONMENT === "local-preview" && env.COMMERCIAL_MODE === "fixture";
export const s = (db, sql, ...values) => db.prepare(sql).bind(...values);
export const PIASTRE = 10000;
export const minimum = 2500;
export const packages = [4900, 14900, 49900];
export const voiceUrl = "https://www.mizanconsult.com/";

export function commercialOrigin(env) {
  try {
    const url = new URL(env.COMMERCIAL_ORIGIN);
    return url.protocol === "https:" && !url.username && !url.password &&
      url.pathname === "/" && !url.search && !url.hash ? url.origin : null;
  } catch {
    return null;
  }
}

export function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export async function hash(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
/** customer_sessions has two writers: central sign-in stores sha256(pepper|token),
 * the dashboard login stores sha256(token). Readers and deletes must accept both. */
export async function sessionHashCandidates(pepper, value) {
  const plain = await hash(value);
  if (!pepper) return [plain, plain];
  return [hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pepper + "|" + value))), plain];
}
export async function mac(secret, value, algorithm = "SHA-256") {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: algorithm }, false, ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

export async function limitedText(request, maxBytes = 65536) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw fail(413, "body_too_large", "Request body exceeds the size limit.");
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export async function bodyJson(request, limit) {
  const text = await limitedText(request, limit);
  return readJson(new Request(request.url, { method: "POST", headers: request.headers, body: text }));
}

export async function rate(db, key, maximum, seconds = 60) {
  const window = now() - now() % seconds;
  const row = await s(db, `INSERT INTO rate_windows (key, window, hits) VALUES (?, ?, 1)
    ON CONFLICT (key, window) DO UPDATE SET hits = hits + 1 WHERE hits < ?
    RETURNING hits`, key, window, maximum).first();
  if (!row) throw fail(429, "rate_limited", "Too many requests. Try again later.");
}

export async function external(url, { method = "GET", headers = {}, body } = {}) {
  const response = await fetch(url, {
    method,
    headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Object.assign(new Error("External request failed"), { httpStatus: response.status });
  return response.json();
}
