// Free Model Registry: strict eligibility over the public catalog metadata.
//
// A model is publicly "free" only when the upstream catalog itself proves it costs nothing:
// the entry is an explicit free variant (":free"), both prompt and completion prices are
// exactly zero, and the request/completion extras that could still bill are absent or zero.
// A zero price is necessary but not sufficient - the id suffix alone never qualifies a
// model, and anything uncertain is excluded rather than shown.
//
// This module only decides display eligibility. It never authorizes inference; the gateway
// (free-gateway.js) re-checks the same route before every call.

import { pricingPolicy } from "./public-catalog.js";

const FREE_SUFFIX = ":free";
const MAX_ID = 240;

function zero(value) {
  if (value == null) return true;             // absent extra fee
  if (typeof value !== "string" || value.trim() === "") return false; // unknown shape -> uncertain
  const number = Number(value);
  return Number.isFinite(number) && number === 0;
}

function textModel(entry) {
  const inputs = entry?.architecture?.input_modalities;
  const outputs = entry?.architecture?.output_modalities;
  return Array.isArray(inputs) && inputs.includes("text") && Array.isArray(outputs) && outputs.includes("text");
}

/**
 * Classifies one raw catalog entry.
 * Returns { eligible: true, model } or { eligible: false, id, reason }.
 */
export function classifyFreeModel(entry) {
  if (!entry || typeof entry.id !== "string" || !entry.id || entry.id.length > MAX_ID) {
    return { eligible: false, id: null, reason: "invalid_id" };
  }
  const id = entry.id;
  // The suffix alone is never proof, but a free variant must be explicit.
  if (!id.endsWith(FREE_SUFFIX)) return { eligible: false, id, reason: "not_free_variant" };
  if (!zero(entry.pricing?.prompt) || !zero(entry.pricing?.completion)) {
    return { eligible: false, id, reason: "nonzero_price" };
  }
  if (!zero(entry.pricing?.request) || !zero(entry.pricing?.internal_reasoning) || !zero(entry.pricing?.image)) {
    return { eligible: false, id, reason: "extra_fee" };
  }
  const overrides = entry.pricing?.overrides;
  if (overrides != null && !(Array.isArray(overrides) && overrides.length === 0)) {
    return { eligible: false, id, reason: "conditional_pricing" };
  }
  if (!textModel(entry)) return { eligible: false, id, reason: "unsupported_modality" };
  const contextLength = Number.isSafeInteger(entry.context_length) && entry.context_length > 0 ? entry.context_length : null;
  return {
    eligible: true,
    model: Object.freeze({
      id,
      name: typeof entry.name === "string" && entry.name ? entry.name.slice(0, MAX_NAME) : id,
      context_length: contextLength,
      // Upstream price is zero, but the provider's own free-tier limits still apply; they are
      // published by the provider and shown as a reference, not invented here.
      upstream_rate_limits: Object.freeze({ per_minute: 20, per_day: 50, per_day_with_credits: 1000 }),
      privacy: privacyLabels(entry),
      policy_reference: Object.freeze({ terms: "https://openrouter.ai/terms", privacy: "https://openrouter.ai/privacy" }),
      quote_only: true,
    }),
  };
}

const MAX_NAME = 240;

// Privacy attributes are kept separate and default to "unknown" unless the catalog states
// them. Retention is never conflated with training.
function privacyLabels(entry) {
  const flag = (value) => (value === true ? "yes" : value === false ? "no" : "unknown");
  const p = entry?.privacy ?? entry?.data_policy ?? {};
  return Object.freeze({
    training_on_inputs: flag(p.training ?? p.trains_on_prompts),
    service_improvement: flag(p.improvement ?? p.uses_for_improvement),
    prompt_retention: flag(p.retention ?? p.retains_prompts),
    human_review: flag(p.human_review),
    verified: false, // catalog metadata is not independent policy verification
  });
}

/**
 * Builds the public free catalog from raw OpenRouter entries. Order is stable by name then id.
 * `approved` optionally restricts to ids an operator has explicitly approved.
 */
export function buildFreeCatalog(entries, { approved = null } = {}) {
  if (!Array.isArray(entries)) throw new Error("Invalid model catalog");
  const allow = approved ? new Set(approved) : null;
  const seen = new Set();
  const models = [];
  const excluded = [];
  for (const entry of entries) {
    const result = classifyFreeModel(entry);
    if (!result.eligible) { excluded.push({ id: result.id, reason: result.reason }); continue; }
    if (allow && !allow.has(result.model.id)) { excluded.push({ id: result.model.id, reason: "not_approved" }); continue; }
    if (seen.has(result.model.id)) continue;
    seen.add(result.model.id);
    models.push(result.model);
  }
  models.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return Object.freeze({
    quote_only: true, currency: "EGP", policy: pricingPolicy,
    models: Object.freeze(models), excluded: Object.freeze(excluded),
  });
}

/** Re-checks one model id against raw entries at call time; null when not eligible now. */
export function eligibleModel(entries, id) {
  if (!Array.isArray(entries) || typeof id !== "string") return null;
  const entry = entries.find((candidate) => candidate?.id === id);
  if (!entry) return null;
  const result = classifyFreeModel(entry);
  return result.eligible ? result.model : null;
}
