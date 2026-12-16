import test from "node:test";
import assert from "node:assert/strict";
import { integrationProvider, integrationStatus } from "../src/integrations/registry.js";

const mcpUrl = "https://mcp.example.test/mcp/message";
const composioEnv = {
  COMPOSIO_API_KEY: "composio_key_never_return_me",
  COMPOSIO_CONNECTIONS_ENABLED: "true",
  COMPOSIO_CALLBACK_VERIFIER_CONFIGURED: "true",
  COMPOSIO_AUTH_CONFIGS: '{"gmail":"ac_gmail"}',
};

test("an explicit zoho-mcp selection with an endpoint selects the Zoho MCP adapter", async () => {
  const provider = integrationProvider({
    ENVIRONMENT: "production",
    MIZAN_INTEGRATION_PROVIDER: "zoho-mcp",
    ZOHO_MCP_URL: mcpUrl,
    ZOHO_MCP_TOKEN: "zoho_token_never_return_me",
    ZOHO_OWNER_TENANT: "tenant-owner",
  });
  assert.equal(provider.id, "zoho-mcp");
  assert.equal(provider.descriptor.id, "zoho-mcp");
  assert.deepEqual(provider.adapter.configuredApps(), { zohocrm: "mcp" });
  const items = await provider.adapter.list(provider.adapter.userRef("tenant-owner"));
  assert.equal(items.length, 1);
  assert.equal(items[0].tenant, "tenant-owner");
  assert.equal(items[0].toolkit.slug, "zoho");
});

test("ZOHO_MCP_URL selects zoho-mcp when no other provider is configured", () => {
  const provider = integrationProvider({
    ENVIRONMENT: "production",
    ZOHO_MCP_URL: mcpUrl,
    ZOHO_OWNER_TENANT: "tenant-owner",
  });
  assert.equal(provider.id, "zoho-mcp");
});

test("explicit selection wins and fails closed when its configuration is missing", () => {
  const explicitMissing = integrationProvider({
    ENVIRONMENT: "production",
    MIZAN_INTEGRATION_PROVIDER: "zoho-mcp",
    ...composioEnv,
  });
  assert.equal(explicitMissing.id, "none");

  const explicitZoho = integrationProvider({
    ENVIRONMENT: "production",
    MIZAN_INTEGRATION_PROVIDER: "zoho-mcp",
    ZOHO_MCP_URL: mcpUrl,
    ...composioEnv,
  });
  assert.equal(explicitZoho.id, "zoho-mcp");

  const explicitComposioMissing = integrationProvider({
    ENVIRONMENT: "production",
    MIZAN_INTEGRATION_PROVIDER: "composio",
  });
  assert.equal(explicitComposioMissing.id, "none");

  const unknown = integrationProvider({
    ENVIRONMENT: "production",
    MIZAN_INTEGRATION_PROVIDER: "not-a-provider",
    ...composioEnv,
  });
  assert.equal(unknown.id, "none");
});

test("Composio still wins when both endpoints are present without explicit selection", () => {
  const provider = integrationProvider({
    ENVIRONMENT: "production",
    ZOHO_MCP_URL: mcpUrl,
    ...composioEnv,
  });
  assert.equal(provider.id, "composio");
});

test("local preview and explicit local keep working outside production", () => {
  assert.equal(integrationProvider({ ENVIRONMENT: "local-preview" }).id, "local");
  assert.equal(integrationProvider({ ENVIRONMENT: "staging", MIZAN_INTEGRATION_PROVIDER: "local" }).id, "local");
  assert.equal(integrationProvider({ ENVIRONMENT: "production", MIZAN_INTEGRATION_PROVIDER: "local" }).id, "none");
});

test("ZOHO_MCP_CONNECTIONS binds client tenant scopes in the registry adapter", async () => {
  const provider = integrationProvider({
    ENVIRONMENT: "production",
    ZOHO_MCP_URL: mcpUrl,
    ZOHO_OWNER_TENANT: "tenant-owner",
    ZOHO_MCP_CONNECTIONS: JSON.stringify({ tenant_client: "client_scope", "bad tenant": "scope" }),
  });
  assert.equal(provider.id, "zoho-mcp");
  const items = await provider.adapter.list(provider.adapter.userRef("tenant_client"));
  assert.equal(items[0].tenant, "tenant_client");
  assert.equal(items[0].scope, "client_scope");
  await assert.rejects(provider.adapter.list(provider.adapter.userRef("tenant_other")),
    { code: "connection_required" });
});

test("integration status reports provider metadata without leaking secrets", () => {
  const status = integrationStatus({
    ENVIRONMENT: "production",
    MIZAN_INTEGRATION_PROVIDER: "zoho-mcp",
    ZOHO_MCP_URL: mcpUrl,
    ZOHO_MCP_TOKEN: "zoho_token_never_return_me",
    ZOHO_OWNER_TENANT: "tenant-owner",
  });
  assert.equal(status.provider, "zoho-mcp");
  assert.equal(status.configured, true);
  assert.equal(status.zoho_mcp_configured, true);
  assert.doesNotMatch(JSON.stringify(status), /never_return_me|mcp\.example\.test/);
});
