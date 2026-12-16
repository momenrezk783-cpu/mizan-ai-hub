# Composio dependency and data-flow disclosure

Status: design disclosure. Nothing in this document is a certification, a data-processing
agreement, or a promise of zero-access privacy.

Sources: the official Composio BYOC page (`https://docs.composio.dev/docs/deployment/byoc`,
read 2026-12-12), the Composio Cloud deployment notes linked from it, and the code in this
repository (`src/commercial/connections.js`, `src/commercial/marketplace-tools.js`,
`migrations/0101_marketplace_tools.sql`).

## Why this document exists

Integrations are optional infrastructure, not Mizan's intelligence. Mizan Core performs
reasoning and orchestration. AI Hub discovers capabilities, binds identities and
entitlements, and governs integrations. Composio is one interchangeable integration
provider.

Before any customer is offered an integration, Mizan must be able to explain exactly which
external services are involved, what data crosses each boundary, and who can technically
reach it. This document is that explanation. It is written to be given to a customer
unchanged.

## 1. Mandatory dependencies

These are required for the current Gmail Profile capability and for account connections.
Removing any of them disables the capability; none is used for model inference.

| Dependency | Role | Mandatory? | Data it receives |
|---|---|---|---|
| Composio API (`backend.composio.dev/api/v3.1` in Composio Cloud) | Connected accounts, OAuth sessions, tool execution | Yes for connections and external tools | Project API key in `x-api-key`; tenant-derived `user_id`; connected-account ids; tool slug, version and arguments; empty `arguments` for Gmail Profile |
| Composio Connect (`connect.composio.dev`) | Hosts the OAuth link the customer opens | Yes for connecting an account | Auth config id, tenant-derived `user_id`; the customer's browser then authenticates directly with the provider |
| Google (or other OAuth provider) | Authorizes the external account | Yes | Customer consent; OAuth token is issued to the Composio OAuth app |
| Composio database and object storage | Stores connected accounts, encrypted provider credentials, logs and large results | Yes | OAuth tokens (encrypted), connection state, tool request and response data depending on retention |
| Composio tool runtime | Executes toolkit code and calls provider APIs | Yes for external tools | Decrypted provider credential in memory; tool arguments; provider response |
| Composio release registry (distributed through Replicated) | Delivers release images and receives installed version/health | Yes in BYOC for images | Release images; installed version; component health (status reporting can be disabled) |
| Temporal Cloud (Composio-provided namespace) | Background workflows for Triggers, credential keep-alive, bulk revocation | Only when those features are used | Workflow inputs, results and errors; mostly identifiers, schedules and retry state |
| Model providers used by tool search | Semantic tool search | Only if search models run outside the customer account | Tool search queries |
| Customer cloud account (AWS/GCP/Azure) | BYOC hosting, KMS, network egress, backups, logs | BYOC only | Everything the BYOC deployment stores; customer controls IAM and billing |
| Mizan AI Hub Worker and D1 | Tenant identity, tool grants, receipts, Glass Box metadata | Yes | Tenant id, tool grant, receipt metadata, sanitized Glass Box events; no tool arguments or results are persisted |
| Inference provider (Workers AI, compatible upstream, or OpenRouter) | Model reasoning | Only for inference, not integrations | Customer prompts and model responses; see the provider's own terms |

### Configuration flags in this repository

`COMPOSIO_CONNECTIONS_ENABLED`, `COMPOSIO_TOOLS_ENABLED`, `COMPOSIO_API_KEY`,
`COMPOSIO_AUTH_CONFIGS`, `COMPOSIO_GMAIL_PROFILE_VERSION`, `COMPOSIO_TOOL_DAILY_LIMIT`,
`COMPOSIO_CALLBACK_VERIFIER_CONFIGURED`. All are off unless explicitly enabled. No tool is
available merely because an account is connected: a tool grant, a pinned version, a live key,
a daily cap and an owned active connection are all required.

## 2. Data flows

### 2.1 Connecting an account

```
customer browser ──► Mizan account UI ──► POST /v1/account/connections/connect
      │                                        │
      │                                        └─► Composio API: create link
      │                                              (auth_config_id, user_id=mizan-hub:<tenant>)
      ◄── redirect_url (connect.composio.dev) ───────┘
      │
      └─► OAuth provider consent ──► Composio callback ──► connected account created
                                        │
customer browser ──► POST /v1/account/connections/complete (session_uri)
                                        └─► Composio API: complete auth
                                              then GET connected account
                                              Mizan verifies: user_id, PRIVATE account,
                                              toolkit, auth config, ACTIVE status
```

Data Mizan receives: `session_uri` (transient, not stored), connected-account id, toolkit
slug, status. Mizan verifies ownership server-side; the request body cannot choose a tenant.
Mizan never receives or stores the OAuth access or refresh token.

### 2.2 Executing an external tool (Gmail Profile)

```
Mizan Worker ──► Composio API: GET /connected_accounts/:id      (ownership re-check)
             ──► Composio API: POST /tools/execute/GMAIL_GET_PROFILE
                    (connected_account_id, user_id, pinned version, empty arguments)
                        │
                        └─► Composio runtime decrypts the credential in memory
                            └─► Gmail API
                                └─► response ──► Composio ──► Mizan Worker
                                                                    │
                                                                    └─► customer (profile fields)
```

Mizan persists a receipt (`marketplace_tool_runs`) with tool id, version, provider, status,
timestamps and tenant id. Mizan does not persist arguments, credentials or the provider
response. The response passes through Worker memory and is returned to the customer.

### 2.3 Revoking an account

Mizan verifies ownership, calls the Composio revoke endpoint, and requires the provider to
confirm `REVOKED`. Local grants remain separate: revoking a connection does not silently
delete tool grants, and deleting a grant does not revoke the connection. Customers must do
both to remove all access.

### 2.4 Support and diagnostics

In Composio Cloud, Composio personnel operate the service. In BYOC, support sessions are on
by default and require customer approval; diagnostics can read logs that may contain tool
request and response data, and an approved operations shell can reach the credentials
available to that pod. The customer can disable support access at install time. Mizan's own
support access is a separate boundary and is governed by scoped, expiring, revocable grants
(see `docs/13-customer-data-sovereignty.md`).

## 3. Access that cannot be designed away

The following parties can technically reach plaintext customer data or credentials in the
current architecture. Mizan must state this to customers rather than claim otherwise.

| Party | Standard Composio Cloud | Composio BYOC |
|---|---|---|
| Customer | Controls their provider account and can revoke OAuth consent | Controls cloud account, IAM, KMS, network, backups and approvals |
| Composio services | Hold encrypted credentials; decrypt in memory to call providers; operate the platform | Decrypt in memory inside the customer cloud account to call providers; operate releases |
| Composio personnel | Platform operators with production access under Composio's controls | No standing access; temporary support sessions only with customer approval (diagnostics default, operations off); shell sessions can reach credentials |
| Customer cloud administrators | Not applicable | Can read the deployment's secrets and data stores |
| Mizan | Holds the Composio project API key and receives tool results; can administer connected accounts for all tenants through that key | Same, unless the customer keeps custody of the project API key and grants Mizan a narrower credential |
| Model provider | Sees prompts and responses when inference is used | Same; not part of the integration path |
| Network/cloud provider | Cloudflare (Mizan Worker, D1) and the customer's cloud provider | Same plus customer cloud provider |

Mizan's current controls reduce but do not eliminate the Mizan row: every connection is
bound to `mizan-hub:<tenant>`, ownership is re-verified before use, tool grants are
tenant-scoped, and receipts are metadata-only. The project API key itself is broad, so a
compromised Mizan Worker or operator could still act across tenants. Tenant-scoped
credentials or per-tenant Composio projects are the architectural fix, not a policy promise.

## 4. What BYOC changes, and what it does not

BYOC (Enterprise, AWS/GCP/Azure) runs Composio in a cloud account the customer owns.
Credentials, logs and the database are stored there; provider requests leave from the
customer's network; the customer approves every release. The customer can supply KMS keys
for every data store.

BYOC does **not**:

- make the deployment air-gapped: provider APIs, the release registry, Temporal Cloud and
  optionally external search models are still reached over the network;
- remove Composio software from the data path: Composio services still decrypt credentials
  in memory to execute tools;
- remove support access unless the customer turns it off and restricts approvers;
- give the customer exclusive control while Mizan holds the project API key;
- include the Composio dashboard, managed OAuth apps, Workbench or self-service custom
  toolkits. The customer uses its own OAuth apps and manages projects through the API.

Customer-managed keys are a different option: the deployment stays in Composio Cloud and
credential decryption moves to a proxy in the customer's cloud. They reduce one access path;
they do not move the whole deployment or the tool runtime.

## 5. Claims Mizan may and may not make

Allowed:

- "Integrations are optional and cannot see data the customer has not connected."
- "Mizan does not store prompts, tool arguments, credentials or tool results in its database."
- "Glass Box records metadata and sanitized outcomes, not private content."
- "BYOC places integration infrastructure, credentials and logs in a cloud account you own,
  subject to the limitations in this document."
- "You can revoke an integration at the provider, and you can revoke local grants."

Not allowed:

- "Zero-access", "operator-blind by guarantee", "air-gapped", or "Composio cannot see your
  data" without the qualifiers above.
- "The customer fully controls execution" while Mizan holds a project-wide API key.
- "BYOC means Mizan has no access." Mizan still receives tool results and holds the API key.

## 6. Mitigations implemented in this repository

- Tenant identity is derived from a verified key or session, never request input.
- Connected accounts are `PRIVATE`, bound to `mizan-hub:<tenant>`, and matched against the
  configured auth config before any use.
- Tool grants are version-pinned per tenant; a changed grant aborts execution.
- Receipts store metadata only and are tenant-scoped.
- External tools require a live key; test keys cannot execute them.
- Provider links are restricted to the `https://connect.composio.dev` origin.
- Provider errors are replaced with generic messages; no provider body is returned.
- Glass Box events are built from an allowlist and reject content fields.
- Support access is scoped, expiring and revocable, and cannot include content scopes.

## 7. Open items before BYOC can be sold

- A signed data-processing agreement and subprocessor list.
- Per-tenant or per-deployment integration credentials to reduce the Mizan key's scope.
- Customer-key custody design and an escrow/recovery procedure for BYOC encryption keys.
- A written support-access policy and customer-visible audit export.
- Verified retention settings in each Composio project, including backups and logs.
- Commercial terms for Enterprise BYOC, cloud spend and support.

## 8. Catalog, least-privilege scopes and write safety (2026-12-16)

The canonical app catalog (`src/integrations/catalog.js`, documented in
`docs/16-external-integrations.md`) is the single registration source for the connections
route, Composio adapter, local mock and marketplace UI. It resolves provider toolkit slugs
(such as `zoho` for canonical `zohocrm`) and declares the narrowest known read/write scopes
and operations per app. `COMPOSIO_AUTH_CONFIGS` accepts canonical IDs or aliases; a
canonical key wins, and a malformed canonical key fails closed. Zoho Bookings is registered
read-only and its writes are rejected before any provider call.

External tool execution now applies `src/integrations/safety.js`: transient read failures
retry with bounded backoff, while write, financial and outbound actions never auto-retry and
require a caller idempotency key. The key is removed before the provider request and the
outcome is cached in a bounded store; the default store is in-memory per Worker isolate, so
a durable store is still an open item for cross-isolate dedupe. Provider errors are replaced
with safe code/status metadata, never provider bodies or credential-bearing messages. No
credentials are added to the catalog, logs or Glass Box evidence, and tenant identity remains
the `mizan-hub:<tenant>` user id rather than a provider credential.

Live verification against provider test accounts remains configuration_required; local
tests cover catalog registration, ownership/config normalization, read retries, write
idempotency and read-only blocking.
