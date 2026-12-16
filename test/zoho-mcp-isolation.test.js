import test from "node:test";
import assert from "node:assert/strict";
import { createZohoMcpAdapter } from "../src/integrations/zoho-mcp/adapter.js";
import { createMcpClient } from "../src/integrations/zoho-mcp/client.js";
import { mockMcpServer } from "./zoho-mcp-fixtures.js";

const url = "https://mcp.example.test/mcp/message";

function tools() {
  const names = ["ZohoMCP_listTools", "ZohoMCP_getSchema", "ZohoMCP_executeTool", "ZohoCRM_searchRecords"];
  const built = {};
  for (const name of names) {
    if (name === "ZohoMCP_listTools") built[name] = { name, handler: () => ({ tools: names.map((n) => ({ name: n })) }) };
    else if (name === "ZohoMCP_getSchema") built[name] = { name, handler: (args) => Object.fromEntries((args.query_params?.tool_names ?? []).map((t) => [t, { name: t, inputSchema: { type: "object" } }])) };
    else built[name] = { name, handler: () => ({ status: "success", data: { ok: true } }) };
  }
  return built;
}

// Separate MCP endpoints, one per connection scope, each with its own server instance.
function twoOrganizations() {
  const ownerServer = mockMcpServer({ tools: tools() });
  const clientServer = mockMcpServer({ tools: tools() });
  const clients = {
    owner: createMcpClient({ url, token: "owner-token", fetchImpl: ownerServer.fetchImpl }),
    client: createMcpClient({ url, token: "client-token", fetchImpl: clientServer.fetchImpl }),
  };
  const scopes = { "tenant-owner": "owner", "tenant-client": "client" };
  const evidence = [];
  const adapter = createZohoMcpAdapter({
    env: { ZOHO_MCP_URL: url, ZOHO_MCP_TOKEN: "owner-token", ZOHO_OWNER_TENANT: "tenant-owner" },
    getConnection: (tenantId) => scopes[tenantId] ?? null,
    clientFor: (scope) => clients[scope],
    glassbox: { record: async (event) => { evidence.push(event); } },
  });
  return { adapter, ownerServer, clientServer, evidence };
}

test("a tenant without a connection is refused", async () => {
  const { adapter } = twoOrganizations();
  await assert.rejects(adapter.execute("crm.customer_lookup", {}, { tenantId: "tenant-stranger" }),
    (error) => error.code === "connection_required");
});

test("the adapter lists connections from either the provider user ref or the raw tenant id", async () => {
  const { adapter } = twoOrganizations();
  const fromRef = await adapter.list(adapter.userRef("tenant-owner"));
  const fromRaw = await adapter.list("tenant-owner");
  assert.equal(fromRef.length, 1);
  assert.equal(fromRef[0].tenant, "tenant-owner");
  assert.equal(fromRef[0].toolkit.slug, "zoho");
  assert.deepEqual(fromRef, fromRaw);
  await assert.rejects(adapter.list(adapter.userRef("tenant-stranger")),
    (error) => error.code === "connection_required");
  assert.deepEqual(adapter.configuredApps(), { zohocrm: "mcp" });
});

test("the owner organization's data is unreachable from a client tenant, and the reverse", async () => {
  const { adapter, ownerServer, clientServer } = twoOrganizations();
  await adapter.execute("crm.customer_lookup", { path_variables: { module: "Leads" } }, { tenantId: "tenant-owner" });
  await adapter.execute("crm.customer_lookup", { path_variables: { module: "Leads" } }, { tenantId: "tenant-client" });
  const executes = (server) => server.calls.filter((call) => call.name === "ZohoMCP_executeTool").length;
  assert.equal(executes(ownerServer), 1);
  assert.equal(executes(clientServer), 1);
  // Each tenant only ever reached its own endpoint.
  assert.ok(ownerServer.calls.length > 0 && clientServer.calls.length > 0);
});

test("isOwned matches one exact tenant scope and never treats the owner as a wildcard", () => {
  const { adapter } = twoOrganizations();
  const item = { id: "owner", tenant: "tenant-owner", scope: "owner", toolkit: { slug: "zoho" }, status: "ACTIVE" };
  assert.equal(adapter.isOwned(item, "tenant-owner"), true);
  assert.equal(adapter.isOwned(item, "tenant-client"), false);
  assert.equal(adapter.isOwned({ ...item, tenant: "tenant-client" }, "tenant-client"), true);
});

test("execution records metadata-only evidence, and a denied write records a denial", async () => {
  const { adapter, evidence } = twoOrganizations();
  const ok = await adapter.execute("crm.customer_lookup", { path_variables: { module: "Leads" } }, { tenantId: "tenant-client", receiptId: "rcpt_1" });
  assert.equal(ok.receipt_id, "rcpt_1");
  assert.equal(evidence.at(-1).event, "tool.succeeded");
  assert.equal(evidence.at(-1).provider, "zoho_mcp");
  // no endpoint, token or argument value leaks into evidence
  const serialized = JSON.stringify(evidence);
  assert.ok(!serialized.includes("owner-token") && !serialized.includes("client-token") && !serialized.includes(url));
  assert.ok(!serialized.includes("Leads"));

  await assert.rejects(adapter.execute("mail.send", {}, { tenantId: "tenant-client" }),
    (error) => error.code === "grant_required");
  assert.equal(evidence.at(-1).event, "tool.denied");
});
