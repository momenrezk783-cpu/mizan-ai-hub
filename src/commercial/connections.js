import { fail, json } from "../lib/http.js";
import { bodyJson, rate } from "./shared.js";
import { integrationProvider } from "../integrations/registry.js";
import { INTEGRATION_LIST, appForToolkit, canonicalAppId } from "../integrations/catalog.js";
import { composioOwnership, composioSafeLink } from "../integrations/composio.js";
import { connectedAccountReference } from "../sovereignty/glassbox.js";

const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{3,150}$/.test(value);

function itemApp(item) {
  const slug = item?.toolkit?.slug;
  return appForToolkit(slug) ?? String(slug ?? "").toLowerCase();
}

export function connectionConfig(env) {
  return integrationProvider(env).adapter.configuredApps();
}

/** Composio's ownership predicate, kept exported for existing callers and tests. */
export function privateMatch(item, tenantId, config) {
  return composioOwnership(item, tenantId, config);
}

/** Composio's link origin check, kept exported for existing callers and tests. */
export function safeLink(raw) {
  return composioSafeLink(raw);
}

export async function connectionAccount({ env, account, request, glassbox }, action, fetcher = fetch) {
  const { id: providerId, adapter } = integrationProvider(env, fetcher);
  const config = adapter.configuredApps();
  const tenantId = account.id;
  const userRef = adapter.userRef(tenantId);
  const supported = INTEGRATION_LIST.map((app) => ({ id: app.id, enabled: Object.hasOwn(config, app.id) }));
  if (!Object.keys(config).length) {
    if (action === "list") return json({ apps: supported, connections: [] });
    throw fail(503, "connections_disabled", "Account connections are not configured.");
  }
  await rate(env.DB, "connections:" + tenantId, 12, 60);
  if (action === "list") {
    const items = await adapter.list(userRef);
    const connections = (Array.isArray(items) ? items : [])
      .filter((item) => adapter.isOwned(item, tenantId, config))
      .map((item) => ({
        id: item.id, app: itemApp(item),
        status: item.status === "ACTIVE" ? "connected" : item.status === "REVOKED" ? "revoked" : "pending",
      }));
    return json({ apps: supported, connections });
  }
  const body = await bodyJson(request, 4096);
  if (action === "connect") {
    const appId = canonicalAppId(body.app);
    if (!appId || !Object.hasOwn(config, appId)) {
      throw fail(400, "app_unavailable", "Application is not configured.");
    }
    const data = await adapter.link(config[appId], userRef);
    const url = adapter.safeLink(data.redirect_url);
    if (!url) throw fail(502, "invalid_connection_link", "Invalid connection link.");
    return json({ redirect_url: url });
  }
  if (action === "complete") {
    if (typeof body.session_uri !== "string" || !body.session_uri || body.session_uri.length > 2048) {
      throw fail(400, "invalid_session", "Invalid authorization session.");
    }
    const data = await adapter.complete(body.session_uri, userRef);
    if (!validId(data.connected_account_id)) throw fail(502, "invalid_connection", "Connection could not be verified.");
    const item = await adapter.get(data.connected_account_id);
    if (!adapter.isOwned(item, tenantId, config) || item.status !== "ACTIVE") {
      await glassbox?.record({
        event: "integration.verification_failed", status: "denied", provider: providerId,
        connected_account_ref: await connectedAccountReference(tenantId, String(data.connected_account_id)),
        error_code: "connection_not_verified",
      });
      throw fail(403, "connection_not_verified", "Connection ownership was not verified.");
    }
    await glassbox?.record({
      event: "integration.connected", status: "succeeded", provider: providerId,
      connected_account_ref: await connectedAccountReference(tenantId, item.id),
      permission_scope: "integration:connect",
    });
    return json({ connected: true, app: itemApp(item) });
  }
  if (action === "revoke") {
    if (!validId(body.id)) throw fail(400, "invalid_connection", "Invalid connection.");
    const item = await adapter.get(body.id);
    if (!adapter.isOwned(item, tenantId, config)) {
      await glassbox?.record({
        event: "integration.verification_failed", status: "denied", provider: providerId,
        connected_account_ref: await connectedAccountReference(tenantId, body.id),
        error_code: "connection_not_found",
      });
      throw fail(404, "connection_not_found", "Connection not found.");
    }
    const result = await adapter.revoke(body.id);
    if (result?.connected_account?.status !== "REVOKED") {
      throw fail(502, "revocation_unconfirmed", "Revocation was not confirmed.");
    }
    await glassbox?.record({
      event: "integration.revoked", status: "revoked", provider: providerId,
      connected_account_ref: await connectedAccountReference(tenantId, body.id),
      permission_scope: "integration:revoke",
    });
    return json({ revoked: true });
  }
  throw fail(404, "not_found", "Connection action not found.");
}
