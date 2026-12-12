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
| Live read execution | **configuration_required**: the connected server answers "Connection not authorised" |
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
- Early reads succeeded (CRM Leads, Desk tickets, Books invoices, Mail messages), which
  proved the shapes. Later in the same session every read returned "Connection not
  authorised", so the Zoho OAuth connection behind the server needs re-authorization. The
  adapter reports the provider error honestly and records a `tool.failed` evidence event.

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

The first candidate the server actually lists is used, so a provider rename degrades to
`capability_unavailable` rather than a wrong call.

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

## Configuration required

- `ZOHO_MCP_URL`: the MCP endpoint. Set in the deployment environment, never committed.
- `ZOHO_MCP_TOKEN`: only if the endpoint requires a bearer header; this endpoint embeds its
  key in the URL, so it is unset.
- Re-authorize the Zoho connection behind the MCP server so reads succeed again.
- `ZOHO_OWNER_TENANT`: the tenant that represents the owner organization.
- Mail and Books reads need the account and organization ids as arguments; they are not
  secrets but must be configured per deployment.

## Files

- `src/integrations/zoho-mcp/client.js`: minimal MCP client.
- `src/integrations/zoho-mcp/capabilities.js`: capability catalog, policy, discovery, execution.
- `src/integrations/zoho-mcp/adapter.js`: integration contract, isolation, evidence.
- `test/zoho-mcp-client.test.js`, `test/zoho-mcp-capabilities.test.js`,
  `test/zoho-mcp-isolation.test.js`, `test/zoho-mcp-fixtures.js`.
- `scripts/zoho-mcp-live.mjs`: opt-in live read-only probe.

## Remaining gaps

- Live read is blocked on provider authorization (configuration_required).
- Writes, mail send and financial actions are implemented but were not executed, by design.
- Billing has report tools only; a direct subscription lookup is not exposed by the server.
- The MCP gateway service (`src/services/mcp-gateway.js`) remains `501`; this adapter is a
  provider integration, not that gateway runtime.
