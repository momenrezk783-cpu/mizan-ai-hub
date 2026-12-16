// Safe retries and write idempotency for external integrations.
//
// Reads may retry transient failures with bounded exponential backoff. Writes, financial
// actions and outbound communications never retry automatically: a timeout after the
// provider accepted a mutation could duplicate it. Instead a caller supplies an idempotency
// key (or derives one with requestFingerprint) and a store deduplicates concurrent and
// repeated calls, caching the outcome within a bounded TTL.
//
// Errors are sanitized before they leave this module: only a safe code, HTTP status and
// retryability survive, never provider bodies, arguments or credential-bearing messages.

import { sanitizeError } from "../sovereignty/redaction.js";

const MAX_ATTEMPTS = 5;
const TRANSIENT_CODES = new Set([
  "timeout", "etimedout", "econnreset", "econnrefused", "enotfound",
  "network_error", "rate_limited", "provider_unavailable", "mcp_timeout", "mcp_unreachable",
]);
const TRANSIENT_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const WRITE_EFFECTS = new Set(["write", "financial", "outbound_communication"]);
const READ_EFFECTS = new Set(["read"]);

function codedError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export function isTransientError(error) {
  if (!error || typeof error !== "object") return false;
  if (error.retryable === true) return true;
  if (error.name === "TimeoutError") return true;
  if (TRANSIENT_STATUSES.has(error.status)) return true;
  return typeof error.code === "string" && TRANSIENT_CODES.has(error.code);
}

/** Returns a fresh error carrying only code, status, safe message and retryability. */
export function safeProviderError(error) {
  const safe = safeMetadata(error);
  const output = new Error(safe.code);
  output.code = safe.code;
  output.status = safe.status;
  if (safe.retryable) output.retryable = true;
  return output;
}

function safeMetadata(error) {
  const { code, status } = sanitizeError(error);
  return { code, status, retryable: isTransientError(error) };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Retries a read-safe operation on transient failures with exponential backoff. Attempts
 * are bounded to one through five inclusive. Non-transient errors are thrown immediately.
 */
export async function withRetry(run, {
  attempts = 3,
  baseDelayMs = 100,
  maxDelayMs = 2000,
  sleep = defaultSleep,
  shouldRetry = isTransientError,
} = {}) {
  if (typeof run !== "function") throw new TypeError("run must be a function");
  const total = Math.min(MAX_ATTEMPTS, Math.max(1, Number.isInteger(attempts) ? attempts : 1));
  const base = Number.isFinite(baseDelayMs) && baseDelayMs >= 0 ? baseDelayMs : 100;
  const cap = Number.isFinite(maxDelayMs) && maxDelayMs >= 0 ? maxDelayMs : 2000;
  for (let attempt = 1; attempt <= total; attempt++) {
    try {
      return await run(attempt);
    } catch (error) {
      if (attempt >= total || !shouldRetry(error)) throw safeProviderError(error);
      const delay = Math.min(cap, base * (2 ** (attempt - 1)));
      await sleep(delay);
    }
  }
  /* c8 ignore next */
  throw safeProviderError(new Error("retry_exhausted"));
}

function canonicalize(value, depth = 0) {
  if (depth > 32) throw new TypeError("idempotency arguments are nested too deeply");
  if (Array.isArray(value)) {
    return value.map((entry) => entry === undefined ? null : canonicalize(entry, depth + 1));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) continue;
      out[key] = canonicalize(value[key], depth + 1);
    }
    return out;
  }
  if (typeof value === "bigint") throw new TypeError("idempotency arguments must be JSON-compatible");
  return value;
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Stable SHA-256 fingerprint of the tenant, app, tool and arguments. Callers may use it as
 * an idempotency key for writes; the tenant is part of the hash so tenants never collide.
 */
export async function requestFingerprint({ tenantId, appId, toolSlug, arguments: args = {}, idempotencyKey } = {}) {
  if (typeof tenantId !== "string" || !tenantId) throw new TypeError("tenantId is required");
  if (typeof appId !== "string" || !appId) throw new TypeError("appId is required");
  if (typeof toolSlug !== "string" || !toolSlug) throw new TypeError("toolSlug is required");
  const material = canonicalize({
    tenantId,
    appId,
    toolSlug,
    arguments: args,
    ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
  });
  const bytes = new TextEncoder().encode("mizan-integration-idempotency:v1:" + JSON.stringify(material));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + toHex(digest);
}

/**
 * In-memory idempotency store with a bounded TTL and entry count. It caches both success
 * and failure outcomes so a repeated write cannot mutate the provider twice while its
 * outcome is still within the TTL. `clear(key)` allows a reconciled retry on demand.
 */
export function createIdempotencyStore({ ttlMs = 24 * 60 * 60 * 1000, now = Date.now, maxEntries = 1000 } = {}) {
  const ttl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 24 * 60 * 60 * 1000;
  const limit = Number.isInteger(maxEntries) && maxEntries > 0 ? maxEntries : 1000;
  const clock = typeof now === "function" ? now : Date.now;
  const entries = new Map();

  function prune() {
    const current = clock();
    for (const [key, entry] of entries) {
      if (entry.expires <= current) entries.delete(key);
    }
    while (entries.size >= limit) entries.delete(entries.keys().next().value);
  }

  return Object.freeze({
    async run(key, fn) {
      if (typeof key !== "string" || !key) throw codedError(400, "idempotency_key_required", "An idempotency key is required.");
      if (typeof fn !== "function") throw new TypeError("fn must be a function");
      prune();
      const existing = entries.get(key);
      if (existing) return existing.promise;
      const entry = { expires: clock() + ttl, promise: null };
      entry.promise = (async () => await fn())();
      entries.set(key, entry);
      return entry.promise;
    },
    clear(key) {
      if (key === undefined) entries.clear();
      else entries.delete(key);
    },
    size: () => entries.size,
  });
}

const defaultStore = createIdempotencyStore();

/**
 * Executes an operation according to its effect. Reads use bounded transient retries.
 * Writes/financial/outbound actions require an idempotency key, never auto-retry and are
 * deduplicated by the store. Deletes are always refused.
 */
export async function executeWithSafety({
  effect,
  key,
  run,
  store = defaultStore,
  retry,
} = {}) {
  if (typeof run !== "function") throw new TypeError("run must be a function");
  if (effect === "delete") throw codedError(403, "delete_disabled", "Delete is disabled for external integrations.");
  if (READ_EFFECTS.has(effect)) return withRetry(run, retry);
  if (!WRITE_EFFECTS.has(effect)) throw codedError(400, "invalid_effect", "Unknown integration operation effect.");
  if (typeof key !== "string" || !key) throw codedError(400, "idempotency_key_required", "An idempotency key is required.");
  if (!store || typeof store.run !== "function") throw new TypeError("store must implement run()");
  return store.run(key, async () => {
    try {
      return await run();
    } catch (error) {
      throw safeProviderError(error);
    }
  });
}
