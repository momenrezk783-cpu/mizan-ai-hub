import test from "node:test";
import assert from "node:assert/strict";
import { organizationContextFor, runCapability } from "../src/integrations/zoho-mcp/capabilities.js";
import { createOrganizationResolver } from "../src/integrations/zoho-mcp/organizations.js";
import { createSchemaCache } from "../src/integrations/zoho-mcp/schema.js";
import { createMcpClient } from "../src/integrations/zoho-mcp/client.js";
import { mockMcpServer } from "./zoho-mcp-fixtures.js";

const url = "https://mcp.example.test/mcp/message";
const FILTERS = ["CancelledDate.Today", "CancelledDate.ThisYear"];

function argsSchema(queryProps, required = []) {
  return { type: "object", properties: { body: { type: "object", properties: { arguments: {
    type: "object", properties: { query_params: { type: "object", required, properties: queryProps } } } } } } };
}

// One server whose executeTool routes by service, with per-product organization lists.
function server({ booksOrgs, billingOrgs }) {
  const tools = {};
  tools.ZohoMCP_listTools = { name: "ZohoMCP_listTools", handler: (a) => ({ tools: Object.keys(tools).filter((n) => n.startsWith(a.query_params.service_name)).map((n) => ({ name: n })), has_more: false }) };
  tools.ZohoMCP_getSchema = { name: "ZohoMCP_getSchema", handler: (a) => {
    const [tool] = a.query_params.tool_names;
    const schemas = {
      ZohoBooks_list_invoices: argsSchema({ organization_id: { type: "string" }, per_page: { type: "integer" } }, ["organization_id"]),
      ZohoBilling_Get_Churned_Subscriptions_Report: argsSchema({ organization_id: { type: "string" }, page: { type: "integer" }, per_page: { type: "integer" }, filter_by: { type: "string", enum: FILTERS } }, ["organization_id", "page", "per_page", "filter_by"]),
      ZohoCRM_getRecords: argsSchema({ per_page: { type: "integer" }, fields: { type: "string" } }, ["fields"]),
    };
    return { [tool]: { name: tool, inputSchema: schemas[tool] ?? { type: "object" } } };
  } };
  tools.ZohoMCP_executeTool = { name: "ZohoMCP_executeTool", handler: (a) => {
    const { service_name, tool_name, arguments: inner } = a.body;
    if (tool_name === "ZohoBooks_list_organizations") return { status: "success", data: { organizations: booksOrgs.map((id) => ({ organization_id: id })) } };
    if (tool_name === "ZohoBilling_List_all_Organizations") return { status: "success", data: { organizations: billingOrgs.map((id) => ({ organization_id: id })) } };
    return { status: "success", data: { service_name, tool_name, echoed: inner, rows: [] } };
  } };
  tools.ZohoBooks_list_invoices = { name: "ZohoBooks_list_invoices" };
  tools.ZohoBilling_Get_Churned_Subscriptions_Report = { name: "ZohoBilling_Get_Churned_Subscriptions_Report" };
  tools.ZohoCRM_getRecords = { name: "ZohoCRM_getRecords" };
  return mockMcpServer({ tools });
}

function clientFor(mock) { return createMcpClient({ url, token: "t", fetchImpl: mock.fetchImpl }); }

function schemasFor(client) {
  return createSchemaCache({ load: async (service, tool) => {
    const schema = await client.callTool("ZohoMCP_getSchema", { query_params: { service_name: service, tool_names: [tool] } });
    return schema?.[tool] ?? null;
  } });
}

test("Books and Billing execute with their own organization, not a shared one", async () => {
  const mock = server({ booksOrgs: ["books-org-1"], billingOrgs: ["billing-org-9"] });
  const client = clientFor(mock);
  const schemas = schemasFor(client);
  const cache = new Map();
  const books = await runCapability(client, "books.invoice_status", { query_params: { per_page: 1 } },
    { schemas, organization: organizationContextFor({ scope: "s1", client, cache }) });
  const billing = await runCapability(client, "billing.subscription_report", { query_params: { page: 1, per_page: 1, filter_by: "CancelledDate.Today" } },
    { schemas, organization: organizationContextFor({ scope: "s1", client, cache }) });
  assert.equal(books.data.echoed.query_params.organization_id, "books-org-1");
  assert.equal(billing.data.echoed.query_params.organization_id, "billing-org-9");
});

test("a client-supplied organization id cannot override the connection's organization", async () => {
  const mock = server({ booksOrgs: ["books-org-1"], billingOrgs: [] });
  const client = clientFor(mock);
  const cache = new Map();
  await assert.rejects(
    runCapability(client, "books.invoice_status", { query_params: { organization_id: "attacker-org", per_page: 1 } },
      { schemas: schemasFor(client), organization: organizationContextFor({ scope: "s1", client, cache }) }),
    (error) => error.code === "organization_override_denied");
  // the provider never received the forged id
  assert.ok(!mock.calls.some((c) => c.name === "ZohoMCP_executeTool" && JSON.stringify(c.args).includes("attacker-org")));
});

test("a Billing filter outside the schema enum is rejected before execution", async () => {
  const mock = server({ booksOrgs: [], billingOrgs: ["billing-org-9"] });
  const client = clientFor(mock);
  await assert.rejects(
    runCapability(client, "billing.subscription_report", { query_params: { page: 1, per_page: 1, filter_by: "Status.All" } },
      { schemas: schemasFor(client), organization: organizationContextFor({ scope: "s1", client, cache: new Map() }) }),
    (error) => error.code === "invalid_arguments" && error.message.includes("CancelledDate.ThisYear"));
  assert.ok(!mock.calls.some((c) => c.name === "ZohoMCP_executeTool" && c.args.body.tool_name === "ZohoBilling_Get_Churned_Subscriptions_Report"));
});

test("tenant A's organization context is not visible to tenant B", async () => {
  // Two scopes share a cache object; each discovery is keyed by scope, so B re-discovers.
  const mock = server({ booksOrgs: ["tenant-a-org"], billingOrgs: [] });
  const client = clientFor(mock);
  const cache = new Map();
  const a = createOrganizationResolver({ cache });
  const b = createOrganizationResolver({ cache });
  assert.equal(await a.resolve("tenant-a", "ZohoBooks", client), "tenant-a-org");
  // tenant B has a different connection: a fresh client with no organizations
  const otherMock = server({ booksOrgs: ["tenant-b-org"], billingOrgs: [] });
  const otherClient = clientFor(otherMock);
  assert.equal(await b.resolve("tenant-b", "ZohoBooks", otherClient), "tenant-b-org");
  // and B never saw A's id from the shared cache
  const bCalls = otherMock.calls.filter((c) => c.args.body.tool_name === "ZohoBooks_list_organizations");
  assert.equal(bCalls.length, 1);
});

test("a CRM tool that declares a contact accountId is not given a mail account", async () => {
  const tools = {};
  tools.ZohoMCP_listTools = { name: "ZohoMCP_listTools", handler: () => ({ tools: [{ name: "ZohoCRM_searchRecords" }], has_more: false }) };
  tools.ZohoMCP_getSchema = { name: "ZohoMCP_getSchema", handler: () => ({ ZohoCRM_searchRecords: { name: "ZohoCRM_searchRecords", inputSchema: {
    type: "object", properties: { path_variables: { type: "object", properties: { accountId: { type: "string" } } }, query_params: { type: "object", properties: { word: { type: "string" } } } } } } }) };
  tools.ZohoMCP_executeTool = { name: "ZohoMCP_executeTool", handler: (a) => ({ status: "success", data: { echoed: a.body.arguments } }) };
  const mock = mockMcpServer({ tools });
  const client = clientFor(mock);
  const result = await runCapability(client, "crm.customer_lookup", { path_variables: { module: "Leads" }, query_params: { word: "x" } },
    { schemas: schemasFor(client), organization: organizationContextFor({ scope: "s1", client, cache: new Map() }) });
  assert.equal(result.status, "success");
  assert.equal(result.data.echoed.path_variables.accountId, undefined);
});

test("a successful read with empty rows is still a success", async () => {
  const mock = server({ booksOrgs: ["books-org-1"], billingOrgs: [] });
  const client = clientFor(mock);
  const result = await runCapability(client, "books.invoice_status", { query_params: { per_page: 1 } },
    { schemas: schemasFor(client), organization: organizationContextFor({ scope: "s1", client, cache: new Map() }) });
  assert.equal(result.status, "success");
  assert.deepEqual(result.data.rows, []);
});

test("a discovery failure is never reported as a successful execution", async () => {
  const mock = server({ booksOrgs: [], billingOrgs: [] });
  const client = clientFor(mock);
  await assert.rejects(
    runCapability(client, "books.invoice_status", { query_params: { per_page: 1 } },
      { schemas: schemasFor(client), organization: organizationContextFor({ scope: "s1", client, cache: new Map() }) }),
    (error) => error.code === "organization_required");
});
