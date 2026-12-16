# Customer data sovereignty and operator-blind privacy

Product principle: **AI Freedom. Customer Control. Verifiable Accountability.**

Mizan gives customers access to powerful AI models, skills and integrations without
requiring them to surrender control over their accounts, data, permissions and business
operations. Mizan Core remains responsible for intelligence and orchestration. AI Hub
remains responsible for capability discovery, identity, entitlements and integration
governance. Glass Box provides accountability. Composio provides optional integration
infrastructure and is replaceable.

This document describes what the architecture enforces, what it only designs, and what it
cannot promise. The provider-specific dependency disclosure is in
[12-composio-dependency-disclosure.md](12-composio-dependency-disclosure.md).

## 1. Ownership boundaries

| Asset | Owner | Mizan's role |
|---|---|---|
| External accounts (Gmail, Sheets, Drive, GitHub, Telegram, Zoho CRM) | Customer | Never owns the account; stores only a connection reference |
| OAuth consent and provider credentials | Customer authorizes; integration provider or customer cloud stores them | Never receives or stores the token |
| Business data reached through an integration | Customer | Processes a result in memory to answer the request; does not persist it |
| Tenant identity, API keys, grants, receipts, Glass Box metadata | Customer data, Mizan-operated service | Stores metadata under tenant isolation |
| Integration infrastructure | Provider (managed) or customer cloud (BYOC) | Configures and uses it through a replaceable adapter |
| Inference inputs and outputs | Customer | Processes through the configured model provider; no training claim is made here |

Rules enforced in code:

- Tenant identity is derived from a verified API key or session, never from request input
  (`src/lib/auth.js`, documented in [01-tenancy-and-data-model.md](01-tenancy-and-data-model.md)).
- A connected account must be `PRIVATE`, bound to the tenant-derived user id, and match the
  configured auth config before any use (`src/integrations/composio.js`).
- A tool grant is per tenant and version-pinned; a changed grant aborts execution
  (`src/commercial/marketplace-tools.js`).
- External tools require a live key, a daily cap and an active owned connection.
- Revocation requires provider confirmation. Local grants are separate, so a customer must
  revoke both to remove all access.
- Provider errors are generic; no provider body is returned (`src/sovereignty/redaction.js`).

## 2. Data classes

| Class | Examples | Stored by Mizan? | Operator-visible? |
|---|---|---|---|
| Customer content | Prompts, messages, files, tool arguments, tool results, model output | No (memory only) | No |
| Credentials | OAuth tokens, provider API keys, session URIs | No (provider/customer cloud stores them) | No |
| Connected-account metadata | Provider account id, app, status | Reference only (hashed in Glass Box) | Grant-scoped |
| Account metadata | Tenant id, name, email, plan, billing state | Yes | Yes |
| Operational metadata | Request ids, usage counters, latency, sanitized error codes | Yes | Yes |
| Glass Box metadata | Actor, tool, scope, status, timestamps, evidence hash | Yes, allowlist only | Grant-scoped |
| Support grants | Scope, operator reference, reason, expiry | Yes | Yes |
| Support tickets | Subject and message sent through `/v1/account/support` | Yes (`commercial_jobs` payload) | Yes (admin) |
| Leads and early-access requests | Name, email, company, website, interest, message | Yes (`leads`) | Yes (admin) |
| Website Intelligence | Target URL, findings, artifacts, evidence | Yes (`website_scans` and children) | Tenant-scoped |
| Rate-limit keys | Raw IP on some routes; hashed email or IP on others | Yes (`rate_windows`) | No |
| Free-model usage counters | Tenant id and account email as `user_id` | Yes (`free_usage`) | No |

There is no column in the sovereignty tables for content, prompts, arguments, results,
tokens or credentials. Adding one would be a schema change visible in review. The rows
above are separate submissions and counters, not inference payloads: support ticket text,
lead details and scan results are stored even though prompts, messages and tool payloads
are not.

## 3. Operator-blind privacy

"Operator-blind" here means blind to customer content by architecture, not by promise:

1. **No content storage.** Inference and tool payloads are not written to D1. Tool receipts
   (`marketplace_tool_runs`) contain tool id, version, provider, day, status and timestamps.
2. **Allowlist Glass Box.** `projectGlassBoxEvent()` projects input onto thirteen metadata
   fields. Unknown fields are dropped; event and status names are enumerated; references must
   match a safe pattern; connected-account ids are replaced by a tenant-salted SHA-256
   reference; evidence is a hash of the facts, never the facts.
3. **Metadata-only admin views.** Admin endpoints expose account metadata, reconciliation
   state, deployment status, support-grant metadata and Glass Box metadata. No admin endpoint
   reads prompts, messages, files, tool arguments or tool results.
4. **Sanitized errors.** `sanitizeError()` returns only a validated error code and HTTP
   status. Provider bodies, stack traces and messages are not surfaced.
5. **No server-side content logging.** The Worker does not log inference request or response
   content. Support ticket text, lead details and Website Intelligence results are stored
   because the customer submitted them for a purpose; they are listed in section 2.
6. **Scoped support access.** Content scopes are rejected by name and by pattern. Grants
   expire within 72 hours, are limited per tenant, are revocable, and every use is recorded.
7. **Retention.** Metadata expires on a schedule; content has nothing to expire.

What operator-blind does **not** mean:

- It does not mean the integration provider or its personnel can never reach credentials.
  Provider services decrypt credentials in memory to call upstream APIs, and support
  sessions may reach logs or credentials under the conditions in document 12.
- It does not mean the platform admin token has no power. `ADMIN_TOKEN` remains a single
  broad operator credential for launch operations. Support grants constrain support
  workflows, not every admin route. Per-operator identity and narrower admin roles are
  future work, listed as an open item.
- It does not cover the model provider, which necessarily sees inference inputs.
- It does not cover infrastructure backups or provider-side logs, which follow the
  providers' retention.

## 4. Glass Box

Glass Box answers "who authorized what, with which capability, under which scope, and what
happened?" It does not answer "what did the customer say?"

Recorded fields (`glassbox_events`):

| Field | Meaning |
|---|---|
| `event` | Allowlisted: integration connected/revoked/verification failed, tool started/succeeded/failed/denied, support granted/revoked/accessed, deployment updated, Glass Box exported |
| `actor_type`, `actor_ref` | `customer`, `operator` or `system`; a reference such as a key id, not a secret |
| `skill_id`, `tool_id`, `provider` | Capability references |
| `connected_account_ref` | One-way tenant-salted reference; never the provider account id |
| `permission_scope` | The scope that authorized the operation |
| `resource_ref` | Receipt or support-grant reference, for independent verification |
| `status` | started, succeeded, failed, denied, revoked or uncertain |
| `error_code` | Sanitized code only |
| `resource_units` | Non-negative integer usage |
| `evidence_hash` | `sha256:` of the canonical metadata, for tamper comparison |
| `created_at` | Unix seconds |

Customer API: `GET /v1/account/glassbox`. Admin metadata view:
`GET /v1/admin/commercial/glassbox`. The existing launch outbox remains separate and holds
metered-usage projections only.

## 5. Support access

Support cannot grant itself access. A customer creates a grant from a verified session:

```
POST /v1/account/support-access
{ "scope": "integration_status", "operator_ref": "mizan-support",
  "reason": "Investigating a connection error", "expires_in": 3600 }
```

Allowed scopes: `account_metadata`, `billing`, `integration_status`, `glassbox_metadata`,
`technical_diagnostics`. Limits: 15 minutes to 72 hours, default 24 hours, at most five
active grants per tenant. Any scope containing content, prompt, message, argument, result,
credential, token, secret, payload, file, body, email or transcript is rejected.

Customers list and revoke at `GET`/`DELETE /v1/account/support-access[/:id]`. Operators
list metadata at `GET /v1/admin/commercial/support-access` and can only revoke, never
create. Each grant, revocation and use appends a Glass Box event.

## 6. Deployment choices

`GET /v1/deployment-options` (public) and `GET /v1/account/sovereignty` return the current
choices. `POST /v1/account/sovereignty/deployment` records a customer choice.

| Mode | Infrastructure | Key custody | Available by default |
|---|---|---|---|
| `mizan-managed` | Provider cloud, operated by Mizan | provider-managed | Yes |
| `byoc` | Customer AWS/GCP/Azure account | customer-managed | No: needs `BYOC_ENABLED=true` and `BYOC_TERMS_APPROVED=true` |
| `customer-managed-keys` | Provider cloud plus a customer-cloud key proxy | customer-managed | No: needs `CUSTOMER_MANAGED_KEYS_ENABLED=true` and `BYOC_TERMS_APPROVED=true` |
| `customer-hosted` | Future customer-hosted execution | customer-hosted | No: `CUSTOMER_HOSTED_ENABLED=true`; not implemented |

Every option returns `zero_access: false` and `air_gapped: false`, with responsibilities,
pricing dependencies and limitations. Selecting BYOC records a choice; it does not provision
a cloud account or move execution by itself. The integration endpoint is configured with
`COMPOSIO_BASE_URL` for a customer BYOC API hostname, and BYOC selection is refused while the
endpoint is still the provider's cloud hostname.

What customers must understand before choosing:

- **Mizan-managed:** fastest, no cloud work. The provider holds credentials; Mizan holds a
  project API key.
- **BYOC:** the customer owns the cloud bill, IAM, network and approvals. It is not
  air-gapped. The customer creates its own OAuth apps. Support access can be disabled.
  Enterprise terms are required.
- **Customer-managed keys:** reduces one decryption path. It does not move the deployment,
  database or runtime. Not every feature may support the proxy.
- **Customer-hosted:** not offered. Do not describe it as available.

## 7. Retention

| Data | Retention |
|---|---|
| Customer content, credentials, prompts, arguments, results, files | Not stored |
| Glass Box events | 365 days |
| Tool receipts (metadata) | 180 days |
| Support grants | Deleted 30 days after expiry; revocation immediate |
| Sessions, login challenges, rate windows | Until expiry plus reconciliation |
| Support tickets, leads, website scans, central auth states/codes/events | No automatic purge implemented; retained until manual deletion (open item) |
| Account, billing and accounting records | Not defined (open item) |

`purgeExpired()` runs during scheduled reconciliation. Infrastructure backups and provider
logs follow Cloudflare's and the integration provider's retention, disclosed rather than
hidden. The public Privacy Policy at `/privacy` states these gaps and marks the retention
periods that still need an owner or legal decision.

## 8. Integration provider neutrality

`src/integrations/contract.js` validates a provider descriptor: deployment modes, BYOC
clouds, credential custody, explicit `zeroAccess`/`airGapped` booleans (a true claim requires
evidence), capabilities, mandatory dependencies and cross-boundary flows. Adapters implement
one interface: `configuredApps`, `userRef`, `isOwned`, `safeLink`, `list`, `link`, `complete`,
`get`, `revoke`, `execute`.

The registry selects Composio when fully configured, the owner-configured Zoho MCP adapter
when `MIZAN_INTEGRATION_PROVIDER=zoho-mcp` or `ZOHO_MCP_URL` is set, a local mock outside
production, or a fail-closed disabled adapter. An explicit provider selection that is missing
its configuration fails closed rather than silently falling back. Mizan's tenancy, metering,
billing and Glass Box code do not import provider-specific modules. The canonical app
catalog, least-privilege scopes, read-only Zoho Bookings policy and write safety contract are
documented in `docs/16-external-integrations.md`; it is metadata and policy only and never
holds credentials or tenant identity.

## 9. Configuration

| Variable | Purpose |
|---|---|
| `COMPOSIO_API_KEY` | Integration project API key (secret; never returned) |
| `COMPOSIO_BASE_URL` | API base; defaults to Composio Cloud, set to the BYOC deployment hostname |
| `COMPOSIO_CONNECTIONS_ENABLED` | Enables connection management |
| `COMPOSIO_TOOLS_ENABLED` | Enables external tool execution |
| `COMPOSIO_AUTH_CONFIGS` | JSON map of canonical app id (or toolkit alias) to auth config id |
| `COMPOSIO_GMAIL_PROFILE_VERSION` | Pinned tool version |
| `COMPOSIO_TOOL_DAILY_LIMIT` | Per-day cap, 1–1000 |
| `COMPOSIO_CALLBACK_VERIFIER_CONFIGURED` | Attests the callback verifier is configured |
| `ZOHO_MCP_URL` | Optional owner-controlled Zoho MCP endpoint; also selects the provider when no explicit provider or Composio config is set |
| `ZOHO_MCP_TOKEN` | Optional bearer header for the MCP endpoint (secret; never returned) |
| `ZOHO_OWNER_TENANT` | Tenant mapped to the owner Zoho MCP scope |
| `ZOHO_MCP_CONNECTIONS` | Optional JSON map of tenant id to Zoho MCP scope |
| `MIZAN_DEPLOYMENT_MODE` | Default deployment profile |
| `MIZAN_INTEGRATION_PROVIDER` | Explicit provider selection (`composio`, `zoho-mcp`, `local`); missing configuration fails closed |
| `MIZAN_INTEGRATION_REGION` | BYOC region metadata |
| `MIZAN_KEY_CUSTODY` | provider-managed, customer-managed or customer-hosted |
| `BYOC_ENABLED`, `BYOC_TERMS_APPROVED` | Gate BYOC and customer-managed keys |
| `CUSTOMER_MANAGED_KEYS_ENABLED`, `CUSTOMER_HOSTED_ENABLED` | Gate the remaining modes |

## 10. Security verification

`test/sovereignty.test.js` covers:

- Glass Box metadata-only storage, content/credential exclusion, hashed connection refs and
  tenant-scoped reads.
- Support grant scope rejection, expiry, revocation, cross-tenant revocation denial and
  audit events.
- Retention purge of expired metadata with active records retained.
- Deployment honesty (`zero_access:false`, `air_gapped:false`) and BYOC gating.
- Secret redaction and sanitized errors.
- Provider neutrality, fail-closed selection and absence of zero-access claims.
- HTTP isolation: two customer sessions cannot see or revoke each other's grants; admin
  routes require the admin token and cannot create grants; credential values never appear
  in responses.

## 11. Residual access paths and open items

Known and disclosed:

- Integration provider personnel and customer cloud administrators, per document 12.
- Mizan's broad `ADMIN_TOKEN`; support grants do not constrain every admin route.
- Mizan holds the integration project API key in managed mode.
- Model and infrastructure providers process data under their own terms.
- D1 backups and provider logs outside the application's retention controls.

Not yet closed:

- Per-operator admin identity, role separation and admin action signing.
- Per-tenant integration credentials or projects.
- Customer-visible audit export and independent verification.
- Actual BYOC provisioning and routing (the choice is recorded; deployment is manual).
- A signed DPA and subprocessor list.
