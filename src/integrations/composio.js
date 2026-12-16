// Composio integration adapter.
//
// All Composio-specific URLs, identity conventions and HTTP calls live here. The rest of the
// Worker talks to the adapter interface in ./contract.js, so replacing the provider does not
// touch Mizan's tenancy, metering, billing or Glass Box code.

import { fail } from "../lib/http.js";
import { INTEGRATION_LIST, appForTool, appForToolkit, isToolAllowed, operationEffect } from "./catalog.js";
import { defineIntegrationProvider } from "./contract.js";
import { executeWithSafety, requestFingerprint } from "./safety.js";

const DEFAULT_BASE = "https://backend.composio.dev/api/v3.1";
const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{3,150}$/.test(value);

// Canonical id first, then the provider toolkit slug and aliases. A present canonical key
// never falls back to an alias, so a stale alias cannot silently re-enable a disabled app.
function configuredAuthConfig(raw, app) {
  if (Object.hasOwn(raw, app.id)) return validId(raw[app.id]) ? raw[app.id] : null;
  for (const key of [app.toolkit, ...app.aliases]) {
    if (Object.hasOwn(raw, key) && validId(raw[key])) return raw[key];
  }
  return null;
}

/** The provider API base. BYOC points this at the customer's deployment hostname. */
export function composioBaseUrl(env) {
  try {
    const url = new URL(env.COMPOSIO_BASE_URL || DEFAULT_BASE);
    if (url.protocol !== "https:" || url.username || url.password) return DEFAULT_BASE;
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch {
    return DEFAULT_BASE;
  }
}

export function composioConfig(env) {
  if (env.COMPOSIO_CONNECTIONS_ENABLED !== "true" ||
      env.COMPOSIO_CALLBACK_VERIFIER_CONFIGURED !== "true" || !env.COMPOSIO_API_KEY) return {};
  try {
    const raw = JSON.parse(env.COMPOSIO_AUTH_CONFIGS || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(INTEGRATION_LIST
      .map((app) => [app.id, configuredAuthConfig(raw, app)])
      .filter(([, authConfigId]) => authConfigId !== null));
  } catch {
    return {};
  }
}

export function composioOwnership(item, tenantId, config) {
  if (item?.user_id !== "mizan-hub:" + tenantId || !validId(item?.id) ||
      item?.experimental?.account_type !== "PRIVATE" ||
      typeof item?.toolkit?.slug !== "string" || !config || typeof config !== "object") return false;
  const slug = item.toolkit.slug.toLowerCase();
  const appId = appForToolkit(slug);
  if (!appId) return false;
  const authConfigId = Object.hasOwn(config, appId) ? config[appId] : config[slug];
  return authConfigId === item?.auth_config?.id;
}

export function composioSafeLink(raw, deploymentOrigin) {
  try {
    const url = new URL(raw);
    const allowed = url.origin === "https://connect.composio.dev" ||
      (deploymentOrigin && url.origin === deploymentOrigin);
    return allowed && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function composioConfigured(env) {
  return Boolean(env.COMPOSIO_API_KEY) &&
    env.COMPOSIO_CONNECTIONS_ENABLED === "true" &&
    env.COMPOSIO_CALLBACK_VERIFIER_CONFIGURED === "true";
}

export const composioDescriptor = defineIntegrationProvider({
  id: "composio",
  name: "Composio",
  deploymentModes: ["mizan-managed", "byoc", "customer-managed-keys"],
  byocClouds: ["aws", "gcp", "azure"],
  customerManagedKeys: true,
  credentialCustody: "Provider-managed in Composio Cloud; customer cloud storage in BYOC",
  zeroAccess: false,
  airGapped: false,
  supportAccess: {
    possible: true,
    customerApproval: true,
    note: "BYOC support sessions require customer approval. Diagnostics can read logs that may contain tool data; an approved shell can reach pod credentials.",
  },
  capabilities: ["list_connections", "connect", "complete_auth", "revoke", "verify_ownership", "execute_tool"],
  mandatoryDependencies: [
    { service: "Composio API", purpose: "Connected accounts, OAuth sessions and tool execution", data: "Project API key; tenant-derived user id; connected-account ids; tool slug, version and arguments" },
    { service: "Composio Connect", purpose: "OAuth link the customer opens", data: "Auth config id; tenant-derived user id; provider consent" },
    { service: "OAuth provider", purpose: "Authorizes the external account", data: "Customer consent; OAuth token issued to the integration provider" },
    { service: "Composio database and object storage", purpose: "Stores connections, encrypted credentials, logs and large results", data: "Encrypted OAuth tokens; connection state; tool request and response data per retention" },
    { service: "Composio tool runtime", purpose: "Executes toolkit code and calls provider APIs", data: "Decrypted credential in memory; tool arguments; provider response" },
    { service: "Composio release registry (Replicated)", purpose: "Delivers releases and receives version/health", data: "Release images; installed version; component health" },
    { service: "Temporal Cloud", purpose: "Background workflows and credential keep-alive", data: "Workflow inputs, results and errors; mostly identifiers and retry state", mandatory: false },
  ],
  crossBoundaryFlows: [
    { destination: "Provider APIs", data: "Tool calls and OAuth token requests carrying the user's credential", when: "Every connection or tool call" },
    { destination: "Composio release registry", data: "Release image requests; installed version and component health", when: "BYOC releases; status reporting can be disabled" },
    { destination: "Temporal Cloud", data: "Workflow inputs, results and errors for background jobs", when: "Triggers, scheduled keep-alive or bulk revocation are used" },
    { destination: "Model providers", data: "Tool search queries", when: "Search models run outside the customer account" },
  ],
  notes: [
    "BYOC is not air-gapped and does not remove the provider software from the data path.",
    "In BYOC, customer cloud administrators can read deployment secrets.",
    "Mizan holds the project API key unless the customer keeps custody and grants a narrower credential.",
  ],
});

function providerPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const { idempotency_key: _localKey, ...forwarded } = payload;
  return forwarded;
}

export function composioAdapter(env, fetcher = fetch, safety = {}) {
  const base = composioBaseUrl(env);
  const deploymentOrigin = new URL(base).origin;
  const { store, retry } = safety ?? {};
  async function call(path, method = "GET", body) {
    const response = await fetcher(base + path, {
      method,
      headers: {
        "x-api-key": env.COMPOSIO_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      throw fail(502, "connection_provider_error", "Connection provider could not complete the request.");
    }
    try {
      return await response.json();
    } catch {
      throw fail(502, "connection_provider_error", "Invalid connection provider response.");
    }
  }

  async function rawExecute(toolSlug, payload) {
    const response = await fetcher(base + "/tools/execute/" + encodeURIComponent(toolSlug), {
      method: "POST",
      headers: {
        "x-api-key": env.COMPOSIO_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw Object.assign(new Error("Provider request failed"), { status: response.status, code: "provider_error" });
    }
    try {
      return await response.json();
    } catch {
      throw Object.assign(new Error("Invalid provider response"), { status: 502, code: "provider_error" });
    }
  }

  return {
    configuredApps: () => composioConfig(env),
    userRef: (tenantId) => "mizan-hub:" + tenantId,
    isOwned: (item, tenantId, config) => composioOwnership(item, tenantId, config ?? composioConfig(env)),
    safeLink: (raw) => composioSafeLink(raw, deploymentOrigin),
    async list(userId) {
      const params = new URLSearchParams({ user_ids: userId, account_type: "PRIVATE", limit: "100" });
      const response = await call("/connected_accounts?" + params);
      return Array.isArray(response.items) ? response.items : [];
    },
    async link(authConfigId, userId) {
      return call("/connected_accounts/link", "POST", { auth_config_id: authConfigId, user_id: userId });
    },
    async complete(sessionUri, userId) {
      return call("/connected_accounts/complete_auth", "POST", { session_uri: sessionUri, user_id: userId });
    },
    get: (id) => call("/connected_accounts/" + encodeURIComponent(id)),
    revoke: (id) => call("/connected_accounts/" + encodeURIComponent(id) + "/revoke", "POST", {}),
    async execute(toolSlug, payload) {
      const appId = appForTool(toolSlug);
      if (!appId) throw fail(403, "tool_not_allowed", "Tool is not available.");
      const effect = operationEffect(appId, toolSlug);
      if (!isToolAllowed(appId, toolSlug)) {
        if (effect === "write") throw fail(403, "read_only", "This integration is read-only.");
        throw fail(403, "tool_not_allowed", "Tool is not available.");
      }
      const forwarded = providerPayload(payload);
      if (effect === "read") {
        return executeWithSafety({
          effect: "read",
          retry,
          run: () => rawExecute(toolSlug, forwarded),
        });
      }
      const idempotencyKey = payload && typeof payload === "object" && !Array.isArray(payload)
        ? payload.idempotency_key : undefined;
      if (typeof idempotencyKey !== "string" || !idempotencyKey || idempotencyKey.length > 200) {
        throw fail(400, "idempotency_key_required", "Writes require an idempotency key.");
      }
      const tenantRef = typeof payload?.user_id === "string" && payload.user_id
        ? payload.user_id : "unknown-tenant";
      const accountRef = typeof payload?.connected_account_id === "string" && payload.connected_account_id
        ? payload.connected_account_id : "unknown-account";
      const key = await requestFingerprint({
        tenantId: tenantRef,
        appId,
        toolSlug,
        arguments: { connected_account_id: accountRef },
        idempotencyKey,
      });
      return executeWithSafety({
        effect,
        key,
        store,
        run: () => rawExecute(toolSlug, forwarded),
      });
    },
  };
}
