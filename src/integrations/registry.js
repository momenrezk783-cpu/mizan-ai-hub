// Integration provider registry.
//
// Selection is explicit and fail-closed: an explicitly named provider must be fully
// configured, otherwise the disabled adapter refuses every operation. With no explicit
// selection, Composio wins when configured, then a configured Zoho MCP endpoint, then the
// local mock outside production.

import { fail } from "../lib/http.js";
import { assertAdapter, defineIntegrationProvider } from "./contract.js";
import { composioAdapter, composioConfigured, composioDescriptor } from "./composio.js";
import { createLocalAdapter, localDescriptor } from "./local.js";
import { mcpConfigured } from "./zoho-mcp/client.js";
import { createZohoMcpAdapter, zohoMcpDescriptor } from "./zoho-mcp/adapter.js";

const disabledDescriptor = defineIntegrationProvider({
  id: "none",
  name: "No integration provider",
  deploymentModes: ["mizan-managed"],
  byocClouds: [],
  customerManagedKeys: false,
  credentialCustody: "None configured",
  zeroAccess: false,
  airGapped: false,
  supportAccess: { possible: false, customerApproval: true, note: "No integration provider is configured." },
  capabilities: [],
  mandatoryDependencies: [],
  crossBoundaryFlows: [],
  notes: ["Fail-closed placeholder. Configure an approved provider to enable integrations."],
});

async function unavailable() {
  throw fail(503, "integration_unavailable", "No integration provider is configured for this deployment.");
}

const disabledAdapter = Object.freeze({
  configuredApps: () => ({}),
  userRef: () => "",
  isOwned: () => false,
  safeLink: () => null,
  list: unavailable,
  link: unavailable,
  complete: unavailable,
  get: unavailable,
  revoke: unavailable,
  execute: unavailable,
});

const ZOHO_SCOPE = /^[a-z][a-z0-9_-]{1,40}$/;

/** Parses optional tenant->scope bindings for the Zoho MCP adapter. Never exposes values. */
function zohoConnectionMap(env) {
  try {
    const raw = JSON.parse(env.ZOHO_MCP_CONNECTIONS || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out = {};
    for (const [tenantId, scope] of Object.entries(raw)) {
      if (typeof tenantId === "string" && tenantId && typeof scope === "string" && ZOHO_SCOPE.test(scope)) {
        out[tenantId] = scope;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function zohoConnectionResolver(env) {
  const map = zohoConnectionMap(env);
  return (tenantId) => map[tenantId] ?? (tenantId === env.ZOHO_OWNER_TENANT ? "owner" : null);
}

function zohoProvider(env, fetcher) {
  return {
    id: "zoho-mcp",
    descriptor: zohoMcpDescriptor,
    adapter: assertAdapter(createZohoMcpAdapter({
      env,
      fetchImpl: fetcher,
      getConnection: zohoConnectionResolver(env),
    }), zohoMcpDescriptor),
  };
}

function composioProvider(env, fetcher) {
  return {
    id: "composio",
    descriptor: composioDescriptor,
    adapter: assertAdapter(composioAdapter(env, fetcher), composioDescriptor),
  };
}

function localProvider() {
  return {
    id: "local",
    descriptor: localDescriptor,
    adapter: assertAdapter(createLocalAdapter(), localDescriptor),
  };
}

function noneProvider() {
  return { id: "none", descriptor: disabledDescriptor, adapter: disabledAdapter };
}

export function integrationProvider(env = {}, fetcher = fetch) {
  const explicit = env.MIZAN_INTEGRATION_PROVIDER;
  if (explicit === "zoho-mcp") return mcpConfigured(env) ? zohoProvider(env, fetcher) : noneProvider();
  if (explicit === "composio") return composioConfigured(env) ? composioProvider(env, fetcher) : noneProvider();
  if (explicit === "local") return env.ENVIRONMENT !== "production" ? localProvider() : noneProvider();
  if (explicit) return noneProvider();
  if (composioConfigured(env)) return composioProvider(env, fetcher);
  if (mcpConfigured(env)) return zohoProvider(env, fetcher);
  if (env.ENVIRONMENT === "local-preview") return localProvider();
  return noneProvider();
}

/** Configuration status for admin surfaces. Booleans only; never a secret value. */
export function integrationStatus(env = {}) {
  const { id, descriptor } = integrationProvider(env);
  return {
    provider: id,
    configured: id !== "none",
    zero_access: descriptor.zeroAccess,
    air_gapped: descriptor.airGapped,
    byoc_clouds: descriptor.byocClouds,
    customer_managed_keys: descriptor.customerManagedKeys,
    connections_enabled: env.COMPOSIO_CONNECTIONS_ENABLED === "true",
    tools_enabled: env.COMPOSIO_TOOLS_ENABLED === "true",
    api_key_configured: Boolean(env.COMPOSIO_API_KEY),
    zoho_mcp_configured: mcpConfigured(env),
  };
}
