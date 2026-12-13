// Free Inference catalog adapter (https://github.com/surendranb/free-inference).
//
// Reads the public providers.json and validates it against the published schema.json
// before anything is imported. A catalog that fails validation is rejected whole, so a
// malformed upstream response can never partially overwrite good data.
//
// Classification rules (policy, not inference):
//   free_type "Rate-limited free"                       -> free_api
//   free_type "Rate-limited free (Experiment)"          -> free_api
//   free_type "Rate-limited free (Free Trial)"          -> trial_credits
//   free_type "Promo free (limited time)"               -> promo
//   free_type "Trial credits"                          -> trial_credits
//   access_method/channel indicating web-only           -> free_website_only
// Connection method is derived separately from access_method:
//   api_key -> own_api_key, login -> oauth, bundled -> external_only, web channel -> external_only.
// Nothing here marks a provider as independently verified.

import { validateJsonSchema } from "./source.js";

export const FREE_INFERENCE_PROVIDERS_URL = "https://freeinference.dev/data/providers.json";
export const FREE_INFERENCE_SCHEMA_URL = "https://freeinference.dev/data/schema.json";
export const FREE_INFERENCE_REPO = "https://github.com/surendranb/free-inference";

const ACCESS = Object.freeze({
  "Rate-limited free": "free_api",
  "Rate-limited free (Experiment)": "free_api",
  "Rate-limited free (Free Trial)": "trial_credits",
  "Promo free (limited time)": "promo",
  "Trial credits": "trial_credits",
});

/**
 * Maps one upstream provider to the two independent dimensions.
 * Returns { freeAccessType, connectionMethod, reasons } - a dimension is null when the
 * upstream data does not establish it, and `reasons` records why.
 */
export function classifyProvider(provider) {
  const reasons = [];
  const channel = provider?.channel ?? null;
  const access = provider?.access_method ?? null;
  const webOnly = channel === "web" || access === "bundled";

  let freeAccessType = ACCESS[provider?.free_type] ?? null;
  if (!freeAccessType) reasons.push("unknown_free_type");
  if (webOnly && (freeAccessType === null || freeAccessType === "free_api")) {
    // A web-only channel can never be free API access.
    if (freeAccessType === "free_api") reasons.push("downgraded_to_website_only");
    freeAccessType = "free_website_only";
  }

  let connectionMethod = null;
  if (webOnly) connectionMethod = "external_only";
  else if (access === "api_key") connectionMethod = "own_api_key";
  else if (access === "login") connectionMethod = "oauth";
  else reasons.push("unknown_access_method");

  return { freeAccessType, connectionMethod, reasons };
}

function normalizeModel(model) {
  const int = (value) => {
    const number = Number(value);
    return value !== "Not published" && Number.isSafeInteger(number) && number > 0 ? number : null;
  };
  return Object.freeze({
    name: String(model.name).slice(0, 200),
    cost: typeof model.cost === "string" ? model.cost.slice(0, 200) : null,
    contextTokens: int(model.context_tokens),
    modality: typeof model.modality === "string" ? model.modality.slice(0, 100) : null,
    rpm: model.rpm ?? null, tpm: model.tpm ?? null, rpd: model.rpd ?? null, tpd: model.tpd ?? null,
    verified: typeof model.verified === "string" ? model.verified : null,
  });
}

function normalizeProvider(provider) {
  const evidence = [provider.url, provider.docs_url, provider.base_url].filter((value) => typeof value === "string" && value.startsWith("https://"));
  return {
    name: String(provider.name).slice(0, 200),
    website: typeof provider.url === "string" ? provider.url : null,
    docsUrl: typeof provider.docs_url === "string" ? provider.docs_url : null,
    signupUrl: typeof provider.url === "string" ? provider.url : null,
    baseUrl: typeof provider.base_url === "string" ? provider.base_url : null,
    upstreamFreeType: provider.free_type ?? null,
    upstreamAccessMethod: provider.access_method ?? null,
    upstreamChannel: provider.channel ?? null,
    cardRequired: typeof provider.card_required === "boolean" ? provider.card_required : null,
    notes: typeof provider.notes === "string" ? provider.notes.slice(0, 1000) : null,
    upstreamStatus: provider.status ?? null,
    upstreamVerified: provider.verified ?? null,
    upstreamVerifiedMethod: provider.verified_method ?? null,
    evidenceUrls: [...new Set(evidence)],
    // Policy claims are stored as claims (NULL when upstream does not state them), never inferred.
    retentionPolicy: typeof provider.retention_policy === "string" ? provider.retention_policy.slice(0, 500) : null,
    trainingPolicy: typeof provider.training_policy === "string" ? provider.training_policy.slice(0, 500) : null,
    models: Array.isArray(provider.models) ? provider.models.filter((m) => m && typeof m.name === "string").map(normalizeModel) : [],
  };
}

/**
 * Creates the adapter. `fetcher` is injectable for deterministic tests.
 * Throws on a network failure, a non-200 response, invalid JSON or schema violations.
 */
export function createFreeInferenceSource({ fetcher = fetch, providersUrl = FREE_INFERENCE_PROVIDERS_URL, schemaUrl = FREE_INFERENCE_SCHEMA_URL } = {}) {
  return Object.freeze({
    id: "free-inference",
    kind: "free_inference",
    sourceRepo: FREE_INFERENCE_REPO,
    sourceUrl: providersUrl,
    schemaUrl,

    async fetchCatalog() {
      const [catalogResponse, schemaResponse] = await Promise.all([
        fetcher(providersUrl, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) }),
        fetcher(schemaUrl, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15_000) }),
      ]);
      if (!catalogResponse.ok || !schemaResponse.ok) throw new Error("source_unavailable");
      const catalog = await catalogResponse.json();
      const schema = await schemaResponse.json();
      const errors = validateJsonSchema(schema, catalog);
      if (errors.length) {
        const error = new Error("source_invalid");
        error.details = errors.slice(0, 10);
        throw error;
      }
      if (!Array.isArray(catalog.providers) || catalog.providers.length === 0) throw new Error("source_empty");
      return {
        dataVersion: typeof catalog.data_version === "string" ? catalog.data_version : null,
        verified: typeof catalog.verified === "string" ? catalog.verified : null,
        providers: catalog.providers.filter((p) => p && typeof p.name === "string").map(normalizeProvider),
      };
    },
  });
}
