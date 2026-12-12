// Mizan capability layer over a progressive-discovery MCP provider.
//
// The rest of Mizan talks in capabilities ("crm.customer_lookup"), never in provider tool
// names. A capability maps to an ordered list of candidate provider tools; discovery picks
// the first candidate the server actually exposes, so a provider rename degrades to a clear
// "unavailable" instead of a wrong call.
//
// Every capability declares its effect. Reads run by default; writes need an explicit grant;
// delete is never allowed; outbound mail and financial actions need an approval on top of a
// grant. A provider tool that is not mapped to a capability cannot be executed.

import { fail } from "../../lib/http.js";

export const EFFECTS = Object.freeze(["read", "write", "financial", "outbound_communication", "delete"]);

// The only tools this provider exposes are the five discovery primitives; every concrete
// operation runs through executeTool after a per-capability allowlist check below.
export const DISCOVERY_TOOLS = Object.freeze([
  "ZohoMCP_listProducts", "ZohoMCP_getFeatures", "ZohoMCP_listTools",
  "ZohoMCP_getSchema", "ZohoMCP_executeTool",
]);

const EXECUTOR = "ZohoMCP_executeTool";

// Capability catalog. `tools` are exact provider tool names, verified against the connected
// server during implementation; the first that the server lists is used.
export const CAPABILITIES = Object.freeze({
  "crm.customer_lookup": Object.freeze({
    service: "ZohoCRM", effect: "read",
    tools: ["ZohoCRM_searchRecords", "ZohoCRM_getRecords"],
    summary: "Look up CRM records by module.",
  }),
  "crm.log_call": Object.freeze({
    service: "ZohoCRM", effect: "write",
    tools: ["ZohoCRM_createCallsRecords"],
    summary: "Log a call against a CRM record.",
  }),
  "desk.ticket_lookup": Object.freeze({
    service: "ZohoDesk", effect: "read",
    tools: ["ZohoDesk_getTickets", "ZohoDesk_searchTickets", "ZohoDesk_getTicket"],
    summary: "Find Desk tickets.",
  }),
  "desk.ticket_create": Object.freeze({
    service: "ZohoDesk", effect: "write",
    tools: ["ZohoDesk_createTicket"],
    summary: "Create a Desk ticket.",
  }),
  "desk.ticket_update": Object.freeze({
    service: "ZohoDesk", effect: "write",
    tools: ["ZohoDesk_updateTicket"],
    summary: "Update a Desk ticket.",
  }),
  "books.invoice_status": Object.freeze({
    service: "ZohoBooks", effect: "read",
    tools: ["ZohoBooks_list_invoices", "ZohoBooks_get_invoice"],
    summary: "Read invoice status.",
  }),
  "books.payment_status": Object.freeze({
    service: "ZohoBooks", effect: "read",
    tools: ["ZohoBooks_list_customer_payments", "ZohoBooks_get_customer_payment"],
    summary: "Read customer payment status.",
  }),
  "mail.read": Object.freeze({
    service: "ZohoMail", effect: "read",
    tools: ["ZohoMail_list_mails"],
    summary: "Read authorized mail.",
  }),
  "mail.send": Object.freeze({
    service: "ZohoMail", effect: "outbound_communication",
    tools: ["ZohoMail_send_mail"],
    summary: "Send mail as the connected account.",
  }),
  // Billing exposes only report tools on the connected server; there is no direct
  // subscription Get/List tool. The capability is bounded to what actually exists.
  "billing.subscription_report": Object.freeze({
    service: "ZohoBilling", effect: "read",
    tools: ["ZohoBilling_Get_Churned_Subscriptions_Report"],
    summary: "Read a Billing subscription report. A direct subscription lookup is not available.",
    limitations: ["report_only", "no_direct_subscription_lookup"],
  }),
});

/**
 * Decides whether a capability may run.
 * @param {string} capability
 * @param {{ granted?: string[], approvals?: string[] }} policy
 *   granted: capabilities the tenant was explicitly granted (writes only need this).
 *   approvals: one-time approvals for outbound/financial actions.
 */
export function authorize(capability, policy = {}) {
  const spec = CAPABILITIES[capability];
  if (!spec) throw fail(404, "capability_not_found", "Unknown capability.");
  if (spec.effect === "delete") {
    throw fail(403, "permission_denied", "Delete is disabled for this provider.");
  }
  if (spec.effect === "read") return spec;
  const granted = new Set(policy.granted ?? []);
  if (!granted.has(capability)) {
    throw fail(403, "grant_required", "This capability needs an explicit grant.");
  }
  if ((spec.effect === "outbound_communication" || spec.effect === "financial") &&
      !(policy.approvals ?? []).includes(capability)) {
    throw fail(403, "approval_required", "This capability needs an approval before it runs.");
  }
  return spec;
}

/**
 * Runs one operation end to end: authorize, discover the provider tool, fetch its schema,
 * execute, and return a receipt-shaped result.
 */
export async function runCapability(client, capability, args, { policy = {}, schemaFirst = true } = {}) {
  const spec = authorize(capability, policy);
  const started = Date.now();

  const tools = await client.callTool("ZohoMCP_listTools", { query_params: { service_name: spec.service, page: 1, page_size: 500 } });
  const listed = new Set((tools?.tools ?? []).map((tool) => tool.name));
  const tool = spec.tools.find((name) => listed.has(name));
  if (!tool) {
    throw fail(503, "capability_unavailable", "The provider does not expose this capability.", { capability });
  }

  if (schemaFirst) {
    const schema = await client.callTool("ZohoMCP_getSchema", { query_params: { service_name: spec.service, tool_names: [tool] } });
    if (!schema || !schema[tool]?.inputSchema) {
      throw fail(502, "schema_unavailable", "The provider did not return a schema for this tool.", { capability });
    }
  }

  const result = await client.callTool(EXECUTOR, { service_name: spec.service, tool_name: tool, arguments: args });
  return Object.freeze({
    capability,
    provider_tool: tool,
    service: spec.service,
    effect: spec.effect,
    status: result?.status ?? "unknown",
    duration_ms: Date.now() - started,
    data: result?.data ?? result,
  });
}

/** Discovery view for a UI: which capabilities the server currently exposes. */
export async function discoverCapabilities(client) {
  const out = {};
  for (const [capability, spec] of Object.entries(CAPABILITIES)) {
    let tools = [];
    try {
      const listed = await client.callTool("ZohoMCP_listTools", { query_params: { service_name: spec.service, page: 1, page_size: 500 } });
      tools = (listed?.tools ?? []).map((tool) => tool.name);
    } catch { tools = []; }
    const available = spec.tools.filter((name) => tools.includes(name));
    out[capability] = Object.freeze({
      service: spec.service,
      effect: spec.effect,
      available: available.length > 0,
      provider_tool: available[0] ?? null,
      ...(spec.limitations ? { limitations: spec.limitations } : {}),
    });
  }
  return out;
}
