// Source adapter interface for free-provider discovery.
//
// A source is any public, machine-readable catalog we are allowed to read. Every adapter
// returns the same normalized shape so synchronization never depends on one vendor's JSON:
//
//   { id, kind, sourceRepo, sourceUrl, schemaUrl, dataVersion,
//     providers: [{ name, website, docsUrl, signupUrl, baseUrl,
//                   upstreamFreeType, upstreamAccessMethod, upstreamChannel,
//                   cardRequired, notes, upstreamStatus, upstreamVerified,
//                   upstreamVerifiedMethod, evidenceUrls,
//                   models: [{ name, cost, contextTokens, modality, rpm, tpm, rpd, tpd, verified }] }] }
//
// Imported data is a claim, not truth: `verification` starts as "imported" and only an
// operator (or an evidence-backed check) can promote it. Unknown fields stay null.

export const SOURCE_KINDS = Object.freeze(["free_inference", "github_release", "provider_catalog", "provider_docs"]);

/** Validates the minimal JSON Schema subset the Free Inference schema uses. */
export function validateJsonSchema(schema, value, path = "$") {
  const errors = [];
  const check = (node, val, where) => {
    if (!node || typeof node !== "object") return;
    if (node.type === "object") {
      if (val === null || typeof val !== "object" || Array.isArray(val)) { errors.push(`${where} must be an object`); return; }
      for (const key of node.required ?? []) if (!(key in val)) errors.push(`${where}.${key} is required`);
      for (const [key, sub] of Object.entries(node.properties ?? {})) if (key in val) check(sub, val[key], `${where}.${key}`);
    } else if (node.type === "array") {
      if (!Array.isArray(val)) { errors.push(`${where} must be an array`); return; }
      val.forEach((item, index) => check(node.items, item, `${where}[${index}]`));
    } else if (node.type === "string") {
      if (typeof val !== "string") errors.push(`${where} must be a string`);
      else if (node.enum && !node.enum.includes(val)) errors.push(`${where} must be one of ${node.enum.join(", ")}`);
    } else if (node.type === "integer") {
      if (!Number.isInteger(val)) errors.push(`${where} must be an integer`);
      else if (node.minimum !== undefined && val < node.minimum) errors.push(`${where} must be >= ${node.minimum}`);
    } else if (node.type === "boolean") {
      if (typeof val !== "boolean") errors.push(`${where} must be a boolean`);
    }
  };
  check(schema, value, path);
  return errors;
}

/** Contract check used by tests and by the registry before running any adapter. */
export function assertSourceAdapter(adapter) {
  for (const field of ["id", "kind", "sourceUrl", "fetchCatalog"]) {
    if (!adapter || typeof adapter[field] !== "function" && typeof adapter[field] !== "string") {
      throw new TypeError(`source adapter is missing ${field}`);
    }
  }
  if (!SOURCE_KINDS.includes(adapter.kind)) throw new TypeError(`unknown source kind ${adapter.kind}`);
  return adapter;
}
