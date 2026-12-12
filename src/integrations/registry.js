// Integration provider registry.
//
// Selection is explicit and fail-closed: Composio only when fully configured, the local mock
// only outside production, otherwise a disabled adapter that refuses every operation.

import { fail } from "../lib/http.js";
import { assertAdapter, defineIntegrationProvider } from "./contract.js";
import { composioAdapter, composioConfigured, composioDescriptor } from "./composio.js";
import { createLocalAdapter, localDescriptor } from "./local.js";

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

export function integrationProvider(env = {}, fetcher = fetch) {
  if (composioConfigured(env)) {
    return {
      id: "composio",
      descriptor: composioDescriptor,
      adapter: assertAdapter(composioAdapter(env, fetcher), composioDescriptor),
    };
  }
  if (env.ENVIRONMENT === "local-preview" ||
      (env.MIZAN_INTEGRATION_PROVIDER === "local" && env.ENVIRONMENT !== "production")) {
    return {
      id: "local",
      descriptor: localDescriptor,
      adapter: assertAdapter(createLocalAdapter(), localDescriptor),
    };
  }
  return { id: "none", descriptor: disabledDescriptor, adapter: disabledAdapter };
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
  };
}
