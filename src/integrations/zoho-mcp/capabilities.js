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
import { createOrganizationResolver } from "./organizations.js";
import { createSchemaCache, validateArguments } from "./schema.js";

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
  // Zoho Bookings is read-only: there are deliberately no write, delete or mutation
  // capabilities for ZohoBookings, so any mutation name fails as capability_not_found before
  // a provider call. Candidate tool names are resolved by discovery; no write tool is mapped.
  "bookings.appointment_lookup": Object.freeze({
    service: "ZohoBookings", effect: "read",
    tools: ["ZohoBookings_listAppointments", "ZohoBookings_getAppointment"],
    summary: "List or read Zoho Bookings appointments.",
  }),
  "bookings.availability_lookup": Object.freeze({
    service: "ZohoBookings", effect: "read",
    tools: ["ZohoBookings_listAvailableSlots"],
    summary: "Read available booking slots.",
  }),
  "bookings.service_lookup": Object.freeze({
    service: "ZohoBookings", effect: "read",
    tools: ["ZohoBookings_listServices"],
    summary: "List Zoho Bookings services.",
  }),
  "bookings.staff_lookup": Object.freeze({
    service: "ZohoBookings", effect: "read",
    tools: ["ZohoBookings_listStaff"],
    summary: "List Zoho Bookings staff.",
  }),
  "bookings.workspace_lookup": Object.freeze({
    service: "ZohoBookings", effect: "read",
    tools: ["ZohoBookings_listWorkspaces"],
    summary: "List Zoho Bookings workspaces.",
  }),
  "bookings.resource_lookup": Object.freeze({
    service: "ZohoBookings", effect: "read",
    tools: ["ZohoBookings_listResources"],
    summary: "List Zoho Bookings resources.",
  }),
  "bookings.date_override_lookup": Object.freeze({
    service: "ZohoBookings", effect: "read",
    tools: ["ZohoBookings_listDateOverrides"],
    summary: "List Zoho Bookings date overrides.",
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

// One listing per service for the life of this client object; discovery is read-only and the
// tool set changes rarely, so refetching it on every call is wasted work. A service can
// expose thousands of tools, so the listing is paged to the end rather than truncated.
const listingCache = new WeakMap();
const MAX_LISTING_PAGES = 20;

async function listServiceTools(client, service) {
  let perClient = listingCache.get(client);
  if (!perClient) { perClient = new Map(); listingCache.set(client, perClient); }
  if (!perClient.has(service)) {
    const names = new Set();
    for (let page = 1; page <= MAX_LISTING_PAGES; page++) {
      const listed = await client.callTool("ZohoMCP_listTools", { query_params: { service_name: service, page, page_size: 500 } });
      for (const tool of listed?.tools ?? []) names.add(tool.name);
      if (!listed?.has_more) break;
    }
    perClient.set(service, names);
  }
  return perClient.get(service);
}

function schemaLoader(client) {
  return async (service, tool) => {
    const schema = await client.callTool("ZohoMCP_getSchema", { query_params: { service_name: service, tool_names: [tool] } });
    return schema?.[tool] ?? null;
  };
}

/**
 * Runs one operation end to end: authorize, discover the provider tool, fetch its cached
 * schema, inject the server-side organization context when the tool needs one, validate the
 * arguments against the schema, execute, and return a receipt-shaped result.
 *
 * `organization` is an optional ({ scope, product }) context. When present, the organization
 * id is discovered from the tenant's own connection and put into the arguments here; a
 * client-supplied organization_id can never override it.
 */
export async function runCapability(client, capability, args, { policy = {}, schemaFirst = true, schemas, organization } = {}) {
  const spec = authorize(capability, policy);
  const started = Date.now();

  const listed = await listServiceTools(client, spec.service);
  const tool = spec.tools.find((name) => listed.has(name));
  if (!tool) {
    throw fail(503, "capability_unavailable", "The provider does not expose this capability.", { capability });
  }

  const resolvedArgs = structuredClone(args ?? {});
  if (schemaFirst) {
    const cache = schemas ?? createSchemaCache({ load: schemaLoader(client) });
    const schema = await cache.get(spec.service, tool);
    // Context injection is keyed by the service the tool belongs to, so Mail only resolves a
    // mailbox and Books/Billing only resolve an organization when their schema asks for one.
    if (organization && CONTEXT_SERVICES.has(spec.service)) {
      const needs = requiredContext(schema.inputSchema);
      if (needs.organization_id) {
        if (args?.query_params?.organization_id !== undefined) {
          throw fail(400, "organization_override_denied", "The organization is chosen by the connection, not by the caller.");
        }
        const orgId = await organization.context.resolve(organization.scope, organization.product ?? spec.service, client);
        resolvedArgs.query_params = { ...(resolvedArgs.query_params ?? {}), organization_id: orgId };
      }
      if (needs.accountId) {
        if (args?.path_variables?.accountId !== undefined && args.path_variables.accountId !== "me") {
          throw fail(400, "account_override_denied", "The mail account is chosen by the connection, not by the caller.");
        }
        const accountId = await organization.context.resolveMailAccount(organization.scope, client);
        if (!accountId) throw fail(409, "mail_account_required", "No mail account is available on this connection.");
        resolvedArgs.path_variables = { ...(resolvedArgs.path_variables ?? {}), accountId };
      }
    }
    const problems = validateArguments(schema.inputSchema, resolvedArgs);
    if (problems.length > 0) {
      throw fail(400, "invalid_arguments", problems[0], { capability, problems: problems.slice(0, 6) });
    }
  }

  const result = await client.callTool(EXECUTOR, { body: { service_name: spec.service, tool_name: tool, arguments: resolvedArgs } });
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

// Services whose tools take a connection-derived context value (organization or mailbox).
const CONTEXT_SERVICES = new Set(["ZohoBooks", "ZohoBilling", "ZohoMail"]);

// Which connection-derived values a tool requires, read from its schema.
function requiredContext(inputSchema) {
  const args = inputSchema?.properties?.body?.properties?.arguments ?? inputSchema;
  return {
    organization_id: Boolean(args?.properties?.query_params?.properties?.organization_id),
    accountId: Boolean(args?.properties?.path_variables?.properties?.accountId),
  };
}

/** Builds an organization context for one tenant scope, bound to its own MCP client. */
export function organizationContextFor({ scope, client, cache, configured }) {
  return { scope, context: createOrganizationResolver({ cache, configured }) };
}

/** Discovery view for a UI: which capabilities the server currently exposes. */
export async function discoverCapabilities(client) {
  const out = {};
  for (const [capability, spec] of Object.entries(CAPABILITIES)) {
    let tools = [];
    try { tools = [...(await listServiceTools(client, spec.service))]; } catch { tools = []; }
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
