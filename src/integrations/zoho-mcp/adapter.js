// Zoho MCP provider adapter.
//
// Bridges the MCP client and the capability layer to Mizan's existing integration contract:
// connection ownership, tenant isolation, execution receipts and metadata-only Glass Box
// evidence. Credentials live only in the worker env; they are never copied into a result,
// a receipt or an evidence event.

import { fail } from "../../lib/http.js";
import { defineIntegrationProvider } from "../contract.js";
import { connectedAccountReference } from "../../sovereignty/glassbox.js";
import { createMcpClient, mcpClientFromEnv, mcpConfigured } from "./client.js";
import { CAPABILITIES, discoverCapabilities, organizationContextFor, runCapability } from "./capabilities.js";
import { createOrganizationResolver } from "./organizations.js";
import { createSchemaCache } from "./schema.js";

export const zohoMcpDescriptor = defineIntegrationProvider({
  id: "zoho-mcp",
  name: "Zoho MCP provider",
  deploymentModes: ["mizan-managed"],
  byocClouds: [],
  customerManagedKeys: false,
  credentialCustody: "Worker secret (MCP endpoint token), never exposed to models or logs",
  zeroAccess: false,
  airGapped: false,
  supportAccess: {
    possible: false,
    customerApproval: true,
    note: "The owner controls the MCP server; no support access runs through this adapter.",
  },
  capabilities: ["list_connections", "verify_ownership", "execute_tool"],
  mandatoryDependencies: [{ service: "mizan-zoho-server", purpose: "Zoho MCP provider", data: "Tool discovery and authorized Zoho operations" }],
  crossBoundaryFlows: [{ destination: "mizan-zoho-server", data: "Capability arguments and results", when: "A granted capability executes" }],
  notes: ["Progressive discovery only: five MCP primitives, no raw Zoho operation is published as a product."],
});

const OWNER_SCOPE = /^[a-z][a-z0-9_-]{1,40}$/;

function assertScope(scope) {
  if (typeof scope !== "string" || !OWNER_SCOPE.test(scope)) throw fail(400, "invalid_scope", "A connection scope is required.");
  return scope;
}

/**
 * Creates the adapter. `getConnection(tenantId)` returns the tenant's Zoho connection
 * reference (a scope string) or null. The owner organization uses its own scope; a client
 * tenant can never resolve to the owner's scope. `clientFor(scope)` returns an MCP client,
 * defaulting to the single worker-configured endpoint.
 */
export function createZohoMcpAdapter({ env = {}, fetchImpl, getConnection, clientFor, glassbox, timeoutMs, configuredOrganization } = {}) {
  const defaultClient = mcpClientFromEnv(env, { fetchImpl, timeoutMs });
  const resolveClient = (scope) => (clientFor ? clientFor(scope) : defaultClient);
  // Organization context is cached per connection scope and kept separate per product, so a
  // Books id is never reused for Billing. Deployment configuration may pin a trusted id.
  const organizationCache = new Map();
  const organizations = createOrganizationResolver({ cache: organizationCache, configured: configuredOrganization });
  // Schema caches are keyed by the client that fetched them, so a tenant's schema is never
  // served from another tenant's connection.
  const schemasByClient = new WeakMap();
  function schemasFor(client) {
    if (!schemasByClient.has(client)) {
      schemasByClient.set(client, createSchemaCache({ load: async (service, tool) => {
        const schema = await client.callTool("ZohoMCP_getSchema", { query_params: { service_name: service, tool_names: [tool] } });
        return schema?.[tool] ?? null;
      } }));
    }
    return schemasByClient.get(client);
  }

  function requireOwned(tenantId) {
    if (typeof tenantId !== "string" || !tenantId) throw fail(401, "authentication_required", "A tenant is required.");
    const scope = getConnection ? getConnection(tenantId) : (tenantId === env.ZOHO_OWNER_TENANT ? "owner" : null);
    if (!scope) throw fail(403, "connection_required", "This tenant has no Zoho connection.");
    const client = resolveClient(scope);
    if (!client) throw fail(503, "integration_unavailable", "The Zoho MCP provider is not configured.");
    return { scope, client };
  }

  const adapter = {
    configuredApps() {
      // One owner-configured MCP connection covers the Zoho capabilities; connections are
      // surfaced under the canonical CRM app and mapped from the provider toolkit slug.
      return mcpConfigured(env) ? { zohocrm: "mcp" } : {};
    },
    userRef(tenantId) {
      return "zoho:" + assertScope(String(tenantId));
    },
    isOwned(item, tenantId) {
      // An item is owned only when it names this exact tenant scope; the owner scope is not
      // a wildcard and never matches a client tenant.
      return Boolean(item) && item.tenant === tenantId && typeof item.scope === "string" && item.scope.length > 0;
    },
    safeLink() { return null; },
    async list(userId) {
      // The connection route passes adapter.userRef(tenantId); direct callers may pass the
      // raw tenant id. Strip only our own prefix and re-validate the tenant scope.
      const tenantId = typeof userId === "string" && userId.startsWith("zoho:") ? userId.slice(5) : userId;
      const { scope } = requireOwned(tenantId);
      return [{ id: scope, tenant: tenantId, scope, toolkit: { slug: "zoho" }, status: "ACTIVE" }];
    },
    async link() { throw fail(501, "not_implemented", "Zoho MCP uses owner-configured credentials."); },
    async complete() { throw fail(501, "not_implemented", "Zoho MCP uses owner-configured credentials."); },
    async get(id) {
      return { id, toolkit: { slug: "zoho" } };
    },
    async revoke() { throw fail(501, "not_implemented", "Revoke the MCP token in the deployment secrets."); },

    /** Discover which Mizan capabilities the connected server exposes. */
    async discover(tenantId) {
      const { scope, client } = requireOwned(tenantId);
      const capabilities = await discoverCapabilities(client);
      return { scope, capabilities };
    },

    /**
     * Executes one capability for a tenant. Writes need a grant; outbound and financial
     * actions also need an approval. Every attempt records metadata-only Glass Box evidence.
     */
    async execute(capability, args, { tenantId, policy = {}, receiptId } = {}) {
      const { scope, client } = requireOwned(tenantId);
      const spec = CAPABILITIES[capability];
      const ref = connectedAccountReference(tenantId, scope);
      const base = { actor_type: "customer", tool_id: String(capability).replace(/[^a-z0-9_]/g, "_").slice(0, 64),
        provider: "zoho_mcp", connected_account_ref: ref, permission_scope: "zoho." + (spec?.effect ?? "read") };
      try {
        const result = await runCapability(client, capability, args, {
          policy, schemas: schemasFor(client), organization: { scope, context: organizations },
        });
        await glassbox?.record?.({ ...base, event: "tool.succeeded", status: "succeeded", resource_ref: receiptId ?? null });
        return Object.freeze({ receipt_id: receiptId ?? null, ...result });
      } catch (error) {
        const denied = error?.status === 403;
        await glassbox?.record?.({ ...base, event: denied ? "tool.denied" : "tool.failed",
          status: denied ? "denied" : "failed", error_code: error?.code ?? "tool_error" });
        throw error;
      }
    },
  };
  return Object.freeze(adapter);
}

/** Convenience factory that reads the endpoint from env and builds the default adapter. */
export function zohoMcpFromEnv(env, options = {}) {
  return createZohoMcpAdapter({ env, ...options });
}

export { createMcpClient };
