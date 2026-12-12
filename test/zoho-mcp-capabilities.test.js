import test from "node:test";
import assert from "node:assert/strict";
import { authorize, CAPABILITIES, discoverCapabilities, runCapability } from "../src/integrations/zoho-mcp/capabilities.js";
import { createMcpClient } from "../src/integrations/zoho-mcp/client.js";
import { mockMcpServer } from "./zoho-mcp-fixtures.js";

const url = "https://mcp.example.test/mcp/message";

// A server that exposes the discovery tools plus the exact priority tools, with the
// argument wrapping mizan-zoho-server requires.
function zohoTools({ extra = [] } = {}) {
  const names = [
    "ZohoMCP_listTools", "ZohoMCP_getSchema", "ZohoMCP_executeTool",
    "ZohoCRM_searchRecords", "ZohoCRM_createCallsRecords",
    "ZohoDesk_getTickets", "ZohoDesk_createTicket", "ZohoDesk_updateTicket",
    "ZohoBooks_list_invoices", "ZohoBooks_get_customer_payment",
    "ZohoMail_list_mails", "ZohoMail_send_mail",
    ...extra,
  ];
  const tools = {};
  for (const name of names) {
    if (name === "ZohoMCP_listTools") {
      tools[name] = { name, handler: (args) => ({ tools: names.map((n) => ({ name: n })), has_more: false }) };
    } else if (name === "ZohoMCP_getSchema") {
      tools[name] = { name, handler: (args) => Object.fromEntries((args.query_params?.tool_names ?? []).map((t) => [t, { name: t, inputSchema: { type: "object" } }])) };
    } else {
      tools[name] = { name, handler: (args) => ({ status: "success", data: { tool: name, echoed: args } }) };
    }
  }
  return tools;
}

function clientFor(server) {
  return createMcpClient({ url, token: "t", fetchImpl: server.fetchImpl });
}

test("a read capability runs the first available provider tool after fetching its schema", async () => {
  const server = mockMcpServer({ tools: zohoTools() });
  const client = clientFor(server);
  const result = await runCapability(client, "crm.customer_lookup", { path_variables: { module: "Leads" } });
  assert.equal(result.capability, "crm.customer_lookup");
  assert.equal(result.provider_tool, "ZohoCRM_searchRecords");
  assert.equal(result.status, "success");
  // schema was fetched before execution
  assert.ok(server.calls.some((call) => call.name === "ZohoMCP_getSchema"));
});

test("a capability the server does not expose fails closed as unavailable", async () => {
  const server = mockMcpServer({ tools: zohoTools() });
  const client = clientFor(server);
  await assert.rejects(runCapability(client, "billing.subscription_report", {}), (error) => {
    assert.equal(error.code, "capability_unavailable");
    return true;
  });
});

test("writes need a grant, outbound mail needs an approval, and delete is always denied", () => {
  // read runs without a grant
  assert.equal(authorize("desk.ticket_lookup").effect, "read");
  // write without grant
  assert.throws(() => authorize("desk.ticket_create", {}), (error) => error.code === "grant_required");
  // write with grant
  assert.equal(authorize("desk.ticket_create", { granted: ["desk.ticket_create"] }).effect, "write");
  // outbound mail: grant alone is not enough
  assert.throws(() => authorize("mail.send", { granted: ["mail.send"] }), (error) => error.code === "approval_required");
  assert.equal(authorize("mail.send", { granted: ["mail.send"], approvals: ["mail.send"] }).effect, "outbound_communication");
  // delete is refused even if a grant names it
  assert.ok(!Object.values(CAPABILITIES).some((spec) => spec.effect === "delete"));
  assert.throws(() => authorize("crm.delete", { granted: ["crm.delete"] }), (error) => error.code === "capability_not_found");
});

test("a denied write never reaches the provider", async () => {
  const server = mockMcpServer({ tools: zohoTools() });
  await assert.rejects(runCapability(clientFor(server), "desk.ticket_create", {}, { policy: {} }),
    (error) => error.code === "grant_required");
  assert.equal(server.calls.length, 0);
});

test("discovery reports availability per capability, with Billing bounded to a report", async () => {
  const server = mockMcpServer({ tools: zohoTools({ extra: ["ZohoBilling_Get_Churned_Subscriptions_Report"] }) });
  const caps = await discoverCapabilities(clientFor(server));
  assert.equal(caps["crm.customer_lookup"].available, true);
  assert.equal(caps["mail.send"].effect, "outbound_communication");
  assert.equal(caps["billing.subscription_report"].available, true);
  assert.deepEqual(caps["billing.subscription_report"].limitations, ["report_only", "no_direct_subscription_lookup"]);
});
