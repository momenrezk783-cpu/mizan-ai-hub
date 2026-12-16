// Local mock integration provider.
//
// Proves that the provider contract is implementable without any external service. It is
// enabled only in local preview or explicit non-production tests, never in production.

import { INTEGRATION_APPS, appById, appForTool, appForToolkit, isToolAllowed } from "./catalog.js";
import { defineIntegrationProvider } from "./contract.js";

export const localDescriptor = defineIntegrationProvider({
  id: "local",
  name: "Local mock integration provider",
  deploymentModes: ["mizan-managed"],
  byocClouds: [],
  customerManagedKeys: false,
  credentialCustody: "In-memory test data only",
  zeroAccess: false,
  airGapped: false,
  supportAccess: {
    possible: false,
    customerApproval: true,
    note: "Test-only provider with no support access.",
  },
  capabilities: ["list_connections", "connect", "complete_auth", "revoke", "verify_ownership", "execute_tool"],
  mandatoryDependencies: [],
  crossBoundaryFlows: [],
  notes: ["Test and local-preview only. Never enabled in production."],
});

const GMAIL_APP = INTEGRATION_APPS.includes("gmail") ? "gmail" : null;

function configuredApps(input) {
  const out = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input)) {
    const appId = appForToolkit(key);
    if (appId && typeof value === "string" && value) out[appId] = value;
  }
  return out;
}

function adapterError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function mockResponse(toolSlug) {
  switch (toolSlug) {
    case "GMAIL_GET_PROFILE":
      return { response: { emailAddress: "local@example.invalid", messagesTotal: 0, threadsTotal: 0 } };
    case "ZOHO_GET_PROFILE":
      return { response: { display_name: "Local Test", email: "local@example.invalid" } };
    case "ZOHO_BOOKINGS_LIST_APPOINTMENTS":
      return { response: { appointments: [] } };
    case "ZOHO_BOOKINGS_GET_APPOINTMENT":
      return { response: { appointment: null } };
    case "ZOHO_BOOKINGS_LIST_SERVICES":
      return { response: { services: [] } };
    case "ZOHO_BOOKINGS_LIST_STAFF":
      return { response: { staff: [] } };
    case "ZOHO_BOOKINGS_LIST_WORKSPACES":
      return { response: { workspaces: [] } };
    default:
      // Never echo arguments: mock output is provider-shaped metadata only.
      return { response: { tool: toolSlug, ok: true } };
  }
}

export function createLocalAdapter({ apps = {}, connections = [] } = {}) {
  const configured = configuredApps(apps);
  const store = new Map(connections.map((item) => [item.id, { ...item }]));
  let sequence = 0;
  const next = () => "lca_" + (++sequence);

  return {
    configuredApps: () => ({ ...configured }),
    userRef: (tenantId) => "local:" + tenantId,
    isOwned(item, tenantId, config) {
      const effective = config ?? configured;
      const appId = appForToolkit(item?.toolkit?.slug);
      if (!appId) return false;
      const configuredConfig = Object.hasOwn(effective, appId)
        ? effective[appId] : effective[item.toolkit.slug];
      return item?.user_id === "local:" + tenantId &&
        configuredConfig !== undefined &&
        configuredConfig === item?.auth_config?.id;
    },
    safeLink(raw) {
      try {
        const url = new URL(raw);
        return ["http://127.0.0.1", "http://localhost"].includes(url.origin) &&
          !url.username && !url.password ? url.href : null;
      } catch {
        return null;
      }
    },
    async list(userId) {
      return [...store.values()].filter((item) => item.user_id === userId);
    },
    async link(authConfigId, userId) {
      const id = next();
      return {
        redirect_url: `http://127.0.0.1/connect/${id}?user=${encodeURIComponent(userId)}` +
          `&config=${encodeURIComponent(authConfigId)}`,
      };
    },
    async complete(sessionUri, userId) {
      let authConfigId = null;
      try { authConfigId = new URL(sessionUri).searchParams.get("config"); } catch { /* invalid session */ }
      const matched = authConfigId === null ? null
        : INTEGRATION_APPS.find((appId) => configured[appId] === authConfigId) ?? null;
      if (authConfigId !== null && !matched) {
        throw adapterError(400, "invalid_session", "Invalid authorization session.");
      }
      const appId = matched ?? GMAIL_APP;
      if (!appId) throw adapterError(400, "invalid_session", "Invalid authorization session.");
      const toolkit = appById(appId).toolkit;
      const id = next();
      store.set(id, {
        id, user_id: userId, status: "ACTIVE",
        toolkit: { slug: toolkit },
        auth_config: { id: matched ? authConfigId : (configured[appId] ?? "local") },
        experimental: { account_type: "PRIVATE" },
      });
      return { connected_account_id: id };
    },
    async get(id) {
      const item = store.get(id);
      if (!item) throw new Error("connected account not found");
      return item;
    },
    async revoke(id) {
      const item = store.get(id);
      if (item) item.status = "REVOKED";
      return { connected_account: { status: "REVOKED" } };
    },
    async execute(toolSlug) {
      const appId = appForTool(toolSlug);
      if (!appId) throw adapterError(403, "tool_not_allowed", "Tool is not available.");
      if (!isToolAllowed(appId, toolSlug)) throw adapterError(403, "read_only", "Tool is read-only for this connection.");
      return { successful: true, data: mockResponse(toolSlug) };
    },
  };
}
