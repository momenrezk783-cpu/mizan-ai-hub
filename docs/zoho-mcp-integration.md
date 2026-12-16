# Zoho MCP provider adapter

Progressive-discovery integration of the owner-controlled `mizan-zoho-server` into Mizan AI
Hub. Mizan talks in capabilities; the provider's raw operations are never published as
products.

## Status model

States used here: **implemented** (code exists), **locally tested** (covered by automated
tests in this repository), **verified** (executed against the connected server), and
**configuration_required** (blocked on a credential or provider setting).

| Item | State |
|---|---|
| MCP client (initialize, tools/list, tools/call) | implemented, locally tested |
| Capability catalog and progressive discovery | implemented, locally tested, verified (discovery only) |
| Permission policy (read default, writes granted, delete disabled, approval for mail/financial) | implemented, locally tested |
| Tenant isolation (owner vs client organization) | implemented, locally tested |
| Glass Box evidence (metadata-only) | implemented, locally tested, verified |
| Per-product organization discovery (Books, Billing) | implemented, locally tested, verified |
| Schema-driven argument validation (required, type, enum) | implemented, locally tested, verified |
| Live read execution (one read per product) | verified: CRM, Desk, Books, Mail, Billing all succeed |
| Registry selection (`MIZAN_INTEGRATION_PROVIDER=zoho-mcp` / `ZOHO_MCP_URL`) and connection listing | implemented, locally tested |
| Zoho Bookings read-only capabilities (`bookings.*`) | implemented, locally tested against a mock MCP server; live tool names configuration_required |
| Mail send, financial actions | implemented behind grant + approval; **not executed** |
| Billing subscription lookup | bounded: report tools only, no direct lookup |

## What was verified against the connected server

Discovery was run read-only against the owner organization:

- The server (`mizan-zoho-server`, MCP `2025-06-18`) exposes exactly the five primitives:
  `ZohoMCP_listProducts`, `getFeatures`, `listTools`, `getSchema`, `executeTool`.
- `listProducts` returns Zoho CRM, Desk, Books, Mail and Billing.
- Argument shapes, discovered from the server's own schemas (documented, not guessed):
  - `getFeatures`/`listTools`/`getSchema` take `{ query_params: { service_name, ... } }`.
  - `executeTool` takes `{ body: { service_name, tool_name, arguments } }`, and `arguments`
    itself nests `path_variables`, `query_params` and `body` per the tool's schema.
  - `getSchema` returns an object keyed by tool name, not `{ tools: [...] }`.
  - Results are wrapped `{ headers, status, data }`.
- An earlier session saw every read return "Connection not authorised" while discovery kept
  working, which isolated the cause to the Zoho OAuth connection, not the MCP transport or
  product scopes. After the connection was re-authorized, one read per product succeeded
  (`ZohoCRM_searchRecords`, `ZohoDesk_getTickets`, `ZohoBooks_list_invoices`,
  `ZohoMail_list_mails`, `ZohoBilling_Get_Churned_Subscriptions_Report`), each recorded as a
  `tool.succeeded` evidence event.
- Services can expose thousands of tools (Books ~1162), so the tool listing is paged to the
  end; a single page would hide tools such as `ZohoBooks_list_invoices`.
- Books and Billing each own their organization list and the ids differ; the organization is
  discovered per product from the connection and never supplied by the caller.
- `filter_by` on the Billing report is an enum in the server's schema; every value comes from
  the schema, none is hardcoded.

## Capabilities

| Capability | Service | Effect | Provider tool(s) |
|---|---|---|---|
| crm.customer_lookup | ZohoCRM | read | searchRecords, getRecords |
| crm.log_call | ZohoCRM | write | createCallsRecords |
| desk.ticket_lookup | ZohoDesk | read | getTickets, searchTickets, getTicket |
| desk.ticket_create | ZohoDesk | write | createTicket |
| desk.ticket_update | ZohoDesk | write | updateTicket |
| books.invoice_status | ZohoBooks | read | list_invoices, get_invoice |
| books.payment_status | ZohoBooks | read | list_customer_payments, get_customer_payment |
| mail.read | ZohoMail | read | list_mails |
| mail.send | ZohoMail | outbound_communication | send_mail |
| billing.subscription_report | ZohoBilling | read | Get_Churned_Subscriptions_Report (report only) |
| bookings.appointment_lookup | ZohoBookings | read | listAppointments, getAppointment (candidate names) |
| bookings.availability_lookup | ZohoBookings | read | listAvailableSlots (candidate name) |
| bookings.service_lookup | ZohoBookings | read | listServices (candidate name) |
| bookings.staff_lookup | ZohoBookings | read | listStaff (candidate name) |
| bookings.workspace_lookup | ZohoBookings | read | listWorkspaces (candidate name) |
| bookings.resource_lookup | ZohoBookings | read | listResources (candidate name) |
| bookings.date_override_lookup | ZohoBookings | read | listDateOverrides (candidate name) |

The first candidate the server actually lists is used, so a provider rename degrades to
`capability_unavailable` rather than a wrong call.

Zoho Bookings is **read-only**: no write, financial, outbound or delete capability exists
for `ZohoBookings`. Any mutation capability name (for example
`bookings.appointment_create`) is refused as `capability_not_found` before a provider call.
The candidate provider tool names above must be confirmed against the live server during
configuration; the read-only policy is enforced in code regardless of which read tool the
server exposes. The matching Composio catalog entry is also read-only (§3 of
`docs/16-external-integrations.md`).

## Permissions

- Reads run by default.
- Writes need an explicit grant (`grant_required`).
- Outbound mail and financial actions need a grant **and** an approval (`approval_required`).
- Delete is always refused, and no capability declares it.
- A denied capability never reaches the provider (asserted in tests).

## Tenant isolation

Each tenant resolves to its own connection scope and MCP client. The owner organization is
`tenant-owner`; a client is `tenant-client`. Tests assert that an execution by one tenant
only ever reaches that tenant's endpoint, that `isOwned` matches one exact scope (the owner is
never a wildcard), and that a tenant without a connection is refused.

## Secrets

The MCP endpoint and any token are read from the worker environment (`ZOHO_MCP_URL`,
optional `ZOHO_MCP_TOKEN`) and are never placed in a result, receipt, evidence event, log or
error. Tests assert the endpoint, token and record data never appear in evidence.

## Organization and account context

`src/integrations/zoho-mcp/organizations.js` discovers each product's context through that
product's own read operation and keeps it separate per product and per connection scope:

- Books: `ZohoBooks_list_organizations`.
- Billing: `ZohoBilling_List_all_Organizations` (never the Books id).
- Mail: `ZohoMail_list_accounts` (primary account first).

A request's organization or mailbox is chosen server-side from the resolved connection. A
client-supplied `organization_id` (or a non-`me` `accountId`) is refused with
`organization_override_denied` / `account_override_denied`. Missing context is
`organization_required` / `mail_account_required`; more than one organization is
`organization_ambiguous` until configuration pins one. ids never appear in an error message
or evidence event.

## Schema-driven arguments

`src/integrations/zoho-mcp/schema.js` fetches each tool's schema once through progressive
discovery, caches it (a failed fetch is never cached), and validates required parameters,
primitive types and enum values before any provider call. Because the schema nests arguments
differently per tool (`body.arguments` for some, top-level buckets for others), both shapes
are handled. Invalid input fails as `invalid_arguments` with the offending field named.

## Registry wiring and connections

`src/integrations/registry.js` selects the Zoho MCP adapter when
`MIZAN_INTEGRATION_PROVIDER=zoho-mcp` (fails closed if `ZOHO_MCP_URL` is absent) or, with no
explicit provider and no Composio config, when `ZOHO_MCP_URL` is set. Composio still wins
when both are configured without explicit selection. `integrationStatus` exposes only
booleans (`zoho_mcp_configured`) and never the endpoint or token.

One owner-configured MCP connection covers the Zoho capabilities. The adapter reports
`configuredApps()` as `{ zohocrm: "mcp" }`; the connections route maps the provider toolkit
slug `zoho` to the canonical app ID `zohocrm`. `list()` accepts either `adapter.userRef(tenant)`
(`zoho:<tenant>`) or the raw tenant ID, strips only its own prefix and re-validates the tenant
through `requireOwned`. `isOwned` still requires an exact tenant match; the owner scope is not
a wildcard. Link/complete/revoke are not implemented for this provider because its
credentials are deployment-managed (they fail with `501`).

## Configuration required

- `ZOHO_MCP_URL`: the MCP endpoint. Set in the deployment environment, never committed.
- `ZOHO_MCP_TOKEN`: only if the endpoint requires a bearer header; this endpoint embeds its
  key in the URL, so it is unset.
- `ZOHO_OWNER_TENANT`: the tenant that represents the owner organization.
- Optional `MIZAN_INTEGRATION_PROVIDER=zoho-mcp` for explicit registry selection.
- Optional `ZOHO_MCP_CONNECTIONS` JSON `{"<tenantId>":"<scope>"}` to bind client scopes.
- The organization and mail account are discovered; a deployment may pin a trusted id with
  `configuredOrganization(scope, product)` when a connection has more than one.

## Files

- `src/integrations/zoho-mcp/client.js`: minimal MCP client.
- `src/integrations/zoho-mcp/capabilities.js`: capability catalog, policy, discovery, execution.
- `src/integrations/zoho-mcp/organizations.js`: per-product organization/mailbox discovery.
- `src/integrations/zoho-mcp/schema.js`: schema cache and schema-driven validation.
- `src/integrations/zoho-mcp/adapter.js`: integration contract, isolation, evidence.
- `test/zoho-mcp-client.test.js`, `test/zoho-mcp-capabilities.test.js`,
  `test/zoho-mcp-schema.test.js`, `test/zoho-mcp-organizations.test.js`,
  `test/zoho-mcp-organization-execution.test.js`, `test/zoho-mcp-isolation.test.js`,
  `test/zoho-mcp-fixtures.js`.
- `scripts/zoho-mcp-live.mjs`: opt-in live read-only probe.

## Remaining gaps

- Writes, mail send and financial actions are implemented but were not executed, by design.
- Billing has report tools only; a direct subscription lookup is not exposed by the server.
- Zoho Bookings candidate provider tool names have not been verified against a live
  connection; the read-only policy itself is covered by local tests.
- The default write idempotency store in `src/integrations/safety.js` is in-memory per
  Worker isolate; a durable cross-isolate store is still required for strict write dedupe
  (see `docs/16-external-integrations.md` §6). The Zoho MCP adapter currently relies on the
  capability layer's grant/approval checks rather than that store.
- A connection that lists several organizations needs one pinned in configuration.
- The MCP gateway service (`src/services/mcp-gateway.js`) remains `501`; this adapter is a
  provider integration, not that gateway runtime.
