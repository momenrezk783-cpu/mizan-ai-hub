// Schema-driven argument handling for the Zoho MCP provider.
//
// The provider publishes each tool's JSON schema through progressive discovery
// (ZohoMCP_getSchema). This module fetches that schema once per service/tool, caches it, and
// uses it to reject bad arguments before any provider call: missing required parameters,
// wrong primitive types, and values outside a declared enum are all refused with an
// actionable error. Nothing here knows a specific enum value; the only source of truth is
// the schema the server returns.
//
// A schema is cached only when it is well formed. A failed or malformed fetch is never
// cached, so a transient provider error cannot pin an empty schema for the rest of the run.

import { fail } from "../../lib/http.js";

const MAX_CACHE_ENTRIES = 256;

// Where mizan-zoho-server nests a tool's arguments. `executeTool` receives
// { body: { service_name, tool_name, arguments } }, and `arguments` itself is grouped into
// these buckets, each described by its own properties object in the schema.
export const ARGUMENT_BUCKETS = Object.freeze(["path_variables", "query_params", "body"]);

// The server nests arguments differently per tool: some schemas wrap them under
// body.arguments, others describe path_variables/query_params/body directly.
function argumentSchema(inputSchema) {
  const wrapped = inputSchema?.properties?.body?.properties?.arguments;
  if (wrapped) return wrapped;
  const props = inputSchema?.properties ?? {};
  if (ARGUMENT_BUCKETS.some((bucket) => props[bucket])) return inputSchema;
  return inputSchema;
}

function bucketProperties(argsSchema, bucket) {
  return argsSchema?.properties?.[bucket]?.properties ?? null;
}

function bucketRequired(argsSchema, bucket) {
  return argsSchema?.properties?.[bucket]?.required ?? [];
}

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function matchesType(value, expected) {
  const actual = typeOf(value);
  if (expected === "integer") return actual === "number" && Number.isInteger(value);
  if (expected === "number") return actual === "number";
  if (expected === "object") return actual === "object";
  return actual === expected;
}

/**
 * Validates arguments against a tool schema. Returns the list of problems (empty when the
 * arguments are acceptable). Enum values are read from the schema, never hardcoded.
 */
export function validateArguments(inputSchema, args = {}) {
  const argsSchema = argumentSchema(inputSchema);
  // A schema that does not describe the argument buckets carries no constraints we can
  // enforce; validating against it would reject legitimate arguments. Real provider
  // schemas always describe the buckets, so this only skips bare placeholder schemas.
  if (!ARGUMENT_BUCKETS.some((bucket) => bucketProperties(argsSchema, bucket))) return [];
  const problems = [];
  for (const bucket of ARGUMENT_BUCKETS) {
    const props = bucketProperties(argsSchema, bucket);
    if (!props) {
      if (args[bucket] !== undefined) problems.push(`${bucket} is not accepted by this tool`);
      continue;
    }
    const provided = args[bucket] ?? {};
    if (typeOf(provided) !== "object") { problems.push(`${bucket} must be an object`); continue; }
    for (const name of bucketRequired(argsSchema, bucket)) {
      if (provided[name] === undefined || provided[name] === null || provided[name] === "") {
        problems.push(`missing required parameter "${name}" in ${bucket}`);
      }
    }
    for (const [name, value] of Object.entries(provided)) {
      const prop = props[name];
      if (!prop) continue; // unknown parameters are left to the provider, which rejects them itself
      if (prop.type && !matchesType(value, prop.type)) {
        problems.push(`${bucket}.${name} must be ${prop.type}`);
        continue;
      }
      if (Array.isArray(prop.enum) && prop.enum.length > 0 && !prop.enum.includes(value)) {
        const shown = prop.enum.slice(0, 8).map((entry) => JSON.stringify(entry)).join(", ");
        const more = prop.enum.length > 8 ? ` (and ${prop.enum.length - 8} more)` : "";
        problems.push(`${bucket}.${name} must be one of ${shown}${more}; got ${JSON.stringify(value)}`);
      }
    }
  }
  return problems;
}

/**
 * Creates a per-client schema cache. `load(service, tool)` performs the actual discovery;
 * the cache keeps a successful schema for reuse and reuses it until `refresh` is asked for.
 */
export function createSchemaCache({ load, maxEntries = MAX_CACHE_ENTRIES } = {}) {
  if (typeof load !== "function") throw new TypeError("load must be a function");
  const entries = new Map();

  async function get(service, tool, { refresh = false } = {}) {
    const key = service + "::" + tool;
    if (!refresh && entries.has(key)) return entries.get(key);
    let schema;
    try { schema = await load(service, tool); } catch { schema = null; }
    if (!schema || !schema.inputSchema) {
      throw fail(502, "schema_unavailable", "The provider did not return a schema for this tool.", { tool });
    }
    if (entries.size >= maxEntries && !entries.has(key)) entries.delete(entries.keys().next().value);
    entries.set(key, schema);
    return schema;
  }

  return Object.freeze({
    get,
    has: (service, tool) => entries.has(service + "::" + tool),
    clear: () => entries.clear(),
    get size() { return entries.size; },
  });
}
