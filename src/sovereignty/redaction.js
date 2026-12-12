// Redaction and metadata-only projection.
//
// Two rules:
//   1. Anything written to Glass Box, an admin surface or an error response is projected
//      through an allowlist, never through a denylist of "known bad" fields.
//   2. Secret-looking text is replaced before it can be stored or returned, as a second line
//      of defence for values that were not supposed to reach this layer at all.

const REDACTED = "[redacted]";

const SECRET_PATTERNS = Object.freeze([
  /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:sk|pk|rk|ak)[-_][A-Za-z0-9_-]{8,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bya29\.[A-Za-z0-9_-]{8,}/g,
  /\b1\/\/[A-Za-z0-9_-]{8,}/g,
  /\b(?:api[_-]?key|token|secret|password)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{8,}/gi,
  /x-api-key\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{8,}/gi,
]);

const DEFAULT_MAX = 300;

export function truncate(value, max = DEFAULT_MAX) {
  const text = String(value);
  return text.length > max ? text.slice(0, max) : text;
}

/** Replaces secret-looking substrings. Never returns the original on a pattern hit. */
export function redactText(value, max = DEFAULT_MAX) {
  let text = truncate(value, max);
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, REDACTED);
  return text;
}

/**
 * Projects a value onto an allowlist of metadata fields.
 * Strings are redacted and truncated; only primitives and short primitive arrays survive.
 * Objects, functions, promises and everything else are dropped.
 */
export function metadataOnly(input, fields) {
  const output = {};
  if (!input || typeof input !== "object") return output;
  for (const field of fields) {
    if (!Object.hasOwn(input, field)) continue;
    const value = input[field];
    if (value === null) {
      output[field] = null;
    } else if (typeof value === "string") {
      output[field] = redactText(value);
    } else if (typeof value === "number" && Number.isFinite(value)) {
      output[field] = value;
    } else if (typeof value === "boolean") {
      output[field] = value;
    } else if (Array.isArray(value) && value.every((entry) => ["string", "number", "boolean"].includes(typeof entry))) {
      output[field] = value.slice(0, 50).map((entry) =>
        typeof entry === "string" ? redactText(entry) : entry);
    }
  }
  return output;
}

/**
 * A sanitized error for logs, Glass Box and admin output. The provider's body, stack and
 * message are never included; only the code and status of a deliberate API error.
 */
export function sanitizeError(error) {
  if (!error || typeof error !== "object") return { code: "internal_error" };
  const code = typeof error.code === "string" && /^[a-z][a-z0-9_]{1,60}$/.test(error.code)
    ? error.code : "internal_error";
  const status = Number.isInteger(error.status) ? error.status : 500;
  return { code, status };
}

/** True when any string in the value still looks like a credential. Used by tests. */
export function containsCredentialMaterial(value, depth = 0) {
  if (depth > 6) return false;
  if (typeof value === "string") {
    return SECRET_PATTERNS.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(value);
    });
  }
  if (Array.isArray(value)) return value.some((entry) => containsCredentialMaterial(entry, depth + 1));
  if (value && typeof value === "object") {
    return Object.entries(value).some(([key, entry]) =>
      containsCredentialMaterial(key, depth + 1) || containsCredentialMaterial(entry, depth + 1));
  }
  return false;
}

/** Stable, one-way reference for a provider identifier such as a connected account id. */
export async function referenceFor(prefix, tenantId, value) {
  const digest = await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(`mizan-ref:v1:${tenantId}:${value}`));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex.slice(0, 24)}`;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

/** Verification evidence: a hash of the facts, never the facts themselves. */
export async function evidenceHash(parts) {
  const canonical = JSON.stringify(canonicalize(parts));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `sha256:${hex}`;
}
