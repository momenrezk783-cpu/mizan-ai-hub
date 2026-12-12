// Local mock integration provider.
//
// Proves that the provider contract is implementable without any external service. It is
// enabled only in local preview or explicit non-production tests, never in production.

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

export function createLocalAdapter({ apps = {}, connections = [] } = {}) {
  const store = new Map(connections.map((item) => [item.id, { ...item }]));
  let sequence = 0;
  const next = () => "lca_" + (++sequence);

  return {
    configuredApps: () => ({ ...apps }),
    userRef: (tenantId) => "local:" + tenantId,
    isOwned(item, tenantId, config) {
      return item?.user_id === "local:" + tenantId &&
        Object.hasOwn(config ?? apps, item?.toolkit?.slug ?? "") &&
        (config ?? apps)[item.toolkit.slug] === item?.auth_config?.id;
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
      const id = next();
      store.set(id, {
        id, user_id: userId, status: "ACTIVE",
        toolkit: { slug: "gmail" }, auth_config: { id: apps.gmail ?? "local" },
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
    async execute() {
      return {
        successful: true,
        data: { response: { emailAddress: "local@example.invalid", messagesTotal: 0, threadsTotal: 0 } },
      };
    },
  };
}
