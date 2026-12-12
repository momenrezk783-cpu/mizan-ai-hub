// Shared vocabulary for Website Intelligence.
//
// Every capability state is one of these words and nothing else. The list is ordered from
// weakest to strongest evidence, and `rank` makes that order machine-checkable: a report may
// never claim a state stronger than the evidence recorded for it.
//
// The rule this module exists to enforce: a declaration is not an implementation. A well-known
// file saying "MCP server here" proves `discovered`; only a successful protocol exchange
// proves more. See docs/website-intelligence.md.

export const STATES = Object.freeze([
  "unavailable",
  "failed",
  "discovered",
  "documented",
  "implemented",
  "tested",
  "deployed",
  "externally_verified",
]);

const RANK = Object.freeze(Object.fromEntries(STATES.map((state, index) => [state, index])));

export function rank(state) {
  const value = RANK[state];
  if (value === undefined) throw new TypeError(`unknown capability state "${state}"`);
  return value;
}

export function isState(state) {
  return Object.hasOwn(RANK, state);
}

/** True when `state` is at least as strong as `floor`. */
export function atLeast(state, floor) {
  return rank(state) >= rank(floor);
}

/** The weakest of the given states; used to combine independent pieces of evidence. */
export function weakest(states) {
  return states.reduce((low, state) => (rank(state) < rank(low) ? state : low), STATES[STATES.length - 1]);
}

export const SEVERITIES = Object.freeze(["info", "low", "medium", "high", "critical"]);

export const CONFIDENCE = Object.freeze(["high", "medium", "low"]);

export const CAPABILITIES = Object.freeze([
  "discoverability",
  "content_accessibility",
  "ai_crawler_readiness",
  "structured_business_data",
  "api_discoverability",
  "authentication_documentation",
  "mcp_availability",
  "a2a_availability",
  "webmcp_discoverability",
  "commerce_discoverability",
  "technical_health",
]);

/**
 * One observation about a website. `source` is the exact URL the observation came from and
 * `evidence` is a short, sanitized excerpt or fact a person could re-check by hand. Nothing is
 * a finding unless it can be traced back to a request that was actually made.
 */
export function finding({
  capability,
  state,
  severity = "info",
  confidence = "high",
  source,
  evidence,
  detail = "",
  observedAt,
  staticOnly = false,
}) {
  if (!CAPABILITIES.includes(capability)) throw new TypeError(`unknown capability "${capability}"`);
  if (!isState(state)) throw new TypeError(`unknown capability state "${state}"`);
  if (!SEVERITIES.includes(severity)) throw new TypeError(`unknown severity "${severity}"`);
  if (!CONFIDENCE.includes(confidence)) throw new TypeError(`unknown confidence "${confidence}"`);
  if (typeof source !== "string" || !source) throw new TypeError("a finding requires a source URL");
  if (typeof evidence !== "string" || !evidence) throw new TypeError("a finding requires evidence");
  return Object.freeze({
    capability,
    state,
    severity,
    confidence,
    source,
    evidence: String(evidence).slice(0, 300),
    detail: String(detail).slice(0, 1000),
    observed_at: observedAt ?? new Date().toISOString(),
    // True when establishing more than the recorded state needs a browser (JavaScript) run.
    static_only: staticOnly,
  });
}

/**
 * The result of one probe. Probes are recorded even when they find nothing, so a report can
 * distinguish "we looked and it was absent" from "we never looked".
 */
export function probeResult({ url, status, state, note = "", contentType = null, bytes = 0 }) {
  return Object.freeze({
    url,
    status: Number.isInteger(status) ? status : null,
    state,
    note: String(note).slice(0, 500),
    content_type: contentType,
    bytes,
  });
}
