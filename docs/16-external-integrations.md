# External integrations: catalog, adapters and safety

Status: implementation and local verification record. This document separates code that
exists (**implemented**), behavior proven by automated tests in this repository
(**locally tested**), behavior previously observed against a live provider (**verified**),
and work blocked on credentials or provider settings (**configuration_required**).

## 0. Repository scope disclosure

The task named `https://github.com/momenrezk783-cpu/mizan-voice-gateway-agents-sdk-v2`.
That repository returned 404/not accessible from this environment, so none of its files were
read or changed. All work below is in `momenrezk783-cpu/mizan-ai-hub`
(`/workspaces/mizan-ai-hub`). If the named repository contains a separate integration
implementation, it remains unaudited by this change.

No production deployment, secret change or business-skill/Glass Box internal change was
made. The work is isolated in a branch for review.

## 1. Status and evidence

| Item | State |
|---|---|
| Canonical catalog for 14 integration apps (`src/integrations/catalog.js`) | implemented, locally tested |
| Composio config normalization (`zoho`/aliases -> canonical IDs) and ownership fix | implemented, locally tested |
| Connection list/connect/complete/revoke canonical mapping | implemented, locally tested; existing Gmail response contract preserved |
| Marketplace UI integration names sourced from the catalog | implemented, locally tested |
| Local mock adapter multi-app completion, ownership and app-aware execution | implemented, locally tested; test/local-preview only |
| Zoho MCP provider selection in the registry (`MIZAN_INTEGRATION_PROVIDER=zoho-mcp` and/or `ZOHO_MCP_URL`) | implemented, locally tested |
| Zoho MCP connection listing via the connection route and user-ref normalization | implemented, locally tested |
| Zoho Bookings read-only catalog policy (writes blocked before provider calls) | implemented, locally tested |
| Zoho Bookings read-only MCP capabilities | implemented, locally tested against a mock MCP server; provider tool names are candidates, live discovery unverified |
| Safe retry + write idempotency helper and Composio read/write wiring | implemented, locally tested |
| Zoho MCP existing CRM/Desk/Books/Billing/Mail reads | previously verified per `docs/zoho-mcp-integration.md`; not re-run here (no live credentials/endpoint in this environment) |
| Live Composio tests for Gmail, Sheets, Drive, GitHub, Telegram, WhatsApp, Facebook, Instagram, Zoho CRM/Desk/Bookings/Books/Billing/Mail | configuration_required: no provider credentials or test accounts are present |
| Live Zoho Bookings read capability test | configuration_required: provider connection and exact server tool names must be verified |
| Durable cross-isolate idempotency store | not implemented; current store is in-memory per isolate (see §7) |

### Commands run

- `npm run check` -> `loaded 22 modules ... services: ai-api (sellable, token), mcp-gateway (blocked, tool_call) ... ok`
- `MIZAN_PREVIEW_RUNTIME=sqlite npm test` -> `tests 436`, `pass 436`, `fail 0` (baseline was 395 passing with the same command)
- `npm run check` and the integration test files were also run directly.

Known environment issue, unchanged by this work: plain `npm test` / `npm run verify` selects
the `workerd` preview path, and the repository's pinned `esbuild@0.17.19` cannot parse the
JSON import attribute in `src/commercial/catalog-store.js` (`Expected ";" but found "with"`).
`MIZAN_PREVIEW_RUNTIME=sqlite` avoids that unrelated bundler path.

## 2. Canonical catalog

`src/integrations/catalog.js` is the single source of truth for app IDs, display names,
provider toolkit slugs and aliases, auth type, read/write scopes, and read/write operations.
It contains metadata and policy only; it never reads env vars, credentials or tenant identity.

Canonical IDs and toolkit slugs:

| Canonical app ID | Display name | Toolkit slug / aliases | Auth | Read-only |
|---|---|---|---|---|
| `gmail` | Gmail | `gmail` | oauth2 | no |
| `googlesheets` | Google Sheets | `googlesheets` | oauth2 | no |
| `googledrive` | Google Drive | `googledrive` | oauth2 | no |
| `github` | GitHub | `github` | oauth2 | no |
| `telegram` | Telegram | `telegram` | api_key | no |
| `whatsapp` | WhatsApp Business | `whatsapp` | oauth2_or_api_key | no |
| `facebook` | Facebook / Messenger | `facebook` | oauth2 | no |
| `instagram` | Instagram | `instagram` | oauth2 | no |
| `zohocrm` | Zoho CRM | `zoho`, alias `zoho-crm` | oauth2 | no |
| `zohodesk` | Zoho Desk | `zoho_desk`, alias `zoho-desk` | oauth2 | no |
| `zohobookings` | Zoho Bookings | `zoho_bookings`, alias `zoho-bookings` | oauth2 | **yes** |
| `zohobooks` | Zoho Books | `zoho_books`, alias `zoho-books` | oauth2 | no |
| `zohobilling` | Zoho Billing | `zoho_billing`, alias `zoho-billing` | oauth2 | no |
| `zohomail` | Zoho Mail | `zoho_mail`, alias `zoho-mail` | oauth2 | no |

The Zoho CRM app keeps the stable canonical ID `zohocrm` while resolving the real Composio
toolkit slug `zoho`. Config keys and connection items using the toolkit slug (or a hyphenated
alias) normalize to the canonical ID. For `COMPOSIO_AUTH_CONFIGS`, a canonical key wins over
an alias; a present but malformed canonical key fails closed instead of falling back to an
alias.

### Operation metadata and least-privilege scopes

Scopes below are the scopes documented for the narrowest read/write use in this catalog;
apply them when creating provider auth configs. Broad provider defaults (for example Zoho
`*.ALL`) are deliberately not used.

| App | Read scopes | Write scopes | Read operations | Write operations |
|---|---|---|---|---|
| `gmail` | `gmail.readonly`, `userinfo.email` | `gmail.send`, `gmail.compose`, `userinfo.email` | `GMAIL_GET_PROFILE`, `GMAIL_FETCH_EMAILS` | `GMAIL_SEND_EMAIL`, `GMAIL_CREATE_EMAIL_DRAFT` |
| `googlesheets` | `spreadsheets.readonly`, `drive.metadata.readonly`, `userinfo.email` | `spreadsheets`, `drive.file`, `userinfo.email` | `GOOGLESHEETS_GET_SPREADSHEET_INFO`, `GOOGLESHEETS_VALUES_GET` | `GOOGLESHEETS_VALUES_UPDATE`, `GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND` |
| `googledrive` | `drive.metadata.readonly`, `userinfo.email` | `drive.file`, `userinfo.email` | `GOOGLEDRIVE_FIND_FILE`, `GOOGLEDRIVE_LIST_FILES` | `GOOGLEDRIVE_CREATE_FILE`, `GOOGLEDRIVE_UPLOAD_FILE` |
| `github` | `read:user`, `public_repo`, `repo:status`, `read:org` | `repo`, `user` | `GITHUB_GET_THE_AUTHENTICATED_USER`, `GITHUB_GET_A_REPOSITORY`, `GITHUB_LIST_REPOSITORY_ISSUES` | `GITHUB_CREATE_AN_ISSUE`, `GITHUB_CREATE_AN_ISSUE_COMMENT`, `GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS` |
| `telegram` | none (bot token) | none (bot token) | `TELEGRAM_GET_ME`, `TELEGRAM_GET_CHAT_HISTORY`, `TELEGRAM_GET_CHAT_MEMBERS_COUNT` | `TELEGRAM_SEND_MESSAGE` |
| `whatsapp` | `whatsapp_business_management` | `whatsapp_business_messaging` | `WHATSAPP_GET_BUSINESS_PROFILE`, `WHATSAPP_GET_MESSAGE_TEMPLATES` | `WHATSAPP_SEND_MESSAGE`, `WHATSAPP_SEND_TEMPLATE_MESSAGE` |
| `facebook` | `public_profile`, `email`, `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `read_insights` | `pages_manage_posts`, `pages_manage_engagement`, `pages_manage_metadata`, `pages_messaging` | `FACEBOOK_GET_CURRENT_USER`, `FACEBOOK_GET_PAGE_DETAILS`, `FACEBOOK_GET_PAGE_CONVERSATIONS` | `FACEBOOK_SEND_MESSAGE`, `FACEBOOK_CREATE_POST` |
| `instagram` | `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement` | `instagram_content_publish`, `instagram_manage_messages` | `INSTAGRAM_GET_USER_INFO`, `INSTAGRAM_GET_CONVERSATION`, `INSTAGRAM_LIST_ALL_CONVERSATIONS` | `INSTAGRAM_SEND_TEXT_MESSAGE` |
| `zohocrm` | `ZohoCRM.modules.READ`, `ZohoCRM.users.READ` | `ZohoCRM.modules.CREATE`, `ZohoCRM.modules.UPDATE` | `ZOHO_GET_PROFILE`, `ZOHO_SEARCH_CONTACTS`, `ZOHO_GET_RECORD` | `ZOHO_CREATE_CONTACT`, `ZOHO_UPSERT_RECORDS` |
| `zohodesk` | `Desk.basic.READ`, `Desk.contacts.READ`, `Desk.search.READ` | `Desk.tickets.CREATE`, `Desk.tickets.UPDATE`, `Desk.contacts.CREATE` | `ZOHO_DESK_LIST_TICKETS`, `ZOHO_DESK_GET_TICKET` | `ZOHO_DESK_CREATE_TICKET`, `ZOHO_DESK_UPDATE_TICKET` |
| `zohobookings` | `zohobookings.data.CREATE` (provider's documented data scope; read-only enforced by allowlist) | none | 8 read operations (see §3) | none |
| `zohobooks` | `ZohoBooks.invoices.READ`, `ZohoBooks.contacts.READ`, `ZohoBooks.settings.READ` | `ZohoBooks.invoices.CREATE`, `ZohoBooks.customerpayments.CREATE` | `ZOHO_BOOKS_LIST_INVOICES`, `ZOHO_BOOKS_GET_INVOICE`, `ZOHO_BOOKS_LIST_CONTACTS`, `ZOHO_BOOKS_LIST_ORGANIZATIONS` | `ZOHO_BOOKS_CREATE_INVOICE`, `ZOHO_BOOKS_CREATE_CUSTOMER_PAYMENT` |
| `zohobilling` | `ZohoSubscriptions.subscriptions.READ`, `ZohoSubscriptions.invoices.READ`, `ZohoSubscriptions.customers.READ`, `ZohoSubscriptions.plans.READ` | `ZohoSubscriptions.subscriptions.UPDATE` | `ZOHO_BILLING_LIST_SUBSCRIPTIONS`, `ZOHO_BILLING_GET_SUBSCRIPTION`, `ZOHO_BILLING_LIST_INVOICES`, `ZOHO_BILLING_LIST_CUSTOMERS`, `ZOHO_BILLING_LIST_PLANS` | `ZOHO_BILLING_CANCEL_SUBSCRIPTION` |
| `zohomail` | `ZohoMail.accounts.READ`, `ZohoMail.messages.READ` | `ZohoMail.messages.CREATE` | `ZOHO_MAIL_ACCOUNTS_LIST_ACCOUNTS`, `ZOHO_MAIL_MESSAGES_LIST_EMAILS`, `ZOHO_MAIL_MESSAGES_GET_MESSAGE_CONTENT` | `ZOHO_MAIL_MESSAGES_SEND_EMAIL`, `ZOHO_MAIL_MESSAGES_CREATE_DRAFT` |

Operation lists are the cataloged/allowlisted operations for each app, not a claim that every
provider tool is safe or tested. `operationEffect` classifies a tool as `read`, `write` or
`unknown`; `isToolAllowed` denies unknown tools and denies every non-read operation on a
read-only app. Meta apps (WhatsApp, Facebook, Instagram) require provider/Meta app
permissions and App Review where applicable. Zoho Bookings' provider documents only one data
scope; read-only is enforced at the operation allowlist.

## 3. Zoho Bookings read-only enforcement

- Catalog: `readOnly: true`, no write operations, no write scopes. Eight read operations:
  `ZOHO_BOOKINGS_GET_APPOINTMENT`, `ZOHO_BOOKINGS_LIST_APPOINTMENTS`,
  `ZOHO_BOOKINGS_LIST_AVAILABLE_SLOTS`, `ZOHO_BOOKINGS_LIST_DATE_OVERRIDES`,
  `ZOHO_BOOKINGS_LIST_RESOURCES`, `ZOHO_BOOKINGS_LIST_SERVICES`,
  `ZOHO_BOOKINGS_LIST_STAFF`, `ZOHO_BOOKINGS_LIST_WORKSPACES`.
- Known mutating tools are listed as `blockedOperations` so they classify as `write` and are
  refused; unknown tools are refused as `unknown` anyway (fail closed).
- Composio adapter: rejects a Bookings write with `403 read_only` before any fetch; rejects
  unknown tools with `403 tool_not_allowed`.
- Local mock adapter: same policy, rejects with `403 read_only` / `403 tool_not_allowed`.
- Zoho MCP capability layer: seven read-only capabilities (`bookings.*`), no ZohoBookings
  write, financial, outbound or delete capability. Mutation-capability attempts fail with
  `capability_not_found` before any provider call. Candidate provider tool names are
  `ZohoBookings_listAppointments`, `ZohoBookings_getAppointment`,
  `ZohoBookings_listAvailableSlots`, `ZohoBookings_listServices`,
  `ZohoBookings_listStaff`, `ZohoBookings_listWorkspaces`,
  `ZohoBookings_listResources`, `ZohoBookings_listDateOverrides`; these must be verified
  against the live connected server during configuration.

## 4. Connections and tenant identity

Tenant identity is derived from the authenticated account/session (`account.id`), never from
request body fields. Provider credentials are separate from tenant identity:

- **Composio**: user IDs are `mizan-hub:<tenant>`. Ownership requires exact user ID match,
  a valid account ID, `experimental.account_type === "PRIVATE"`, a recognized toolkit slug,
  and auth config match. Config normalization now recognizes the real `zoho` slug for
  `zohocrm`; list/complete return canonical app IDs (`zohocrm`), while the existing Gmail
  response contract remains `{connected: true, app: "gmail"}`.
- **Zoho MCP**: credentials/endpoint are worker secrets (`ZOHO_MCP_URL`, optional
  `ZOHO_MCP_TOKEN`), never returned in results, receipts or Glass Box evidence. Each tenant
  resolves to its own connection scope (`ZOHO_MCP_CONNECTIONS` map or `ZOHO_OWNER_TENANT`);
  `isOwned` matches one exact tenant. The adapter accepts its own `zoho:<tenant>` user ref in
  `list()` and strips only that prefix before re-validating the tenant.
- **Local mock**: test-only; configured app map is normalized to canonical IDs; ownership
  requires the exact `local:<tenant>` user ID and matching config. It is never selected in
  production.

The connections route lists all 14 canonical apps with `enabled` computed from the active
adapter's configured apps. Unconfigured apps cannot be connected. The marketplace UI reads
display names from the same catalog instead of a hardcoded list.

## 5. Provider configuration

### Composio

Required env:

- `COMPOSIO_API_KEY`
- `COMPOSIO_CONNECTIONS_ENABLED=true`
- `COMPOSIO_CALLBACK_VERIFIER_CONFIGURED=true`
- `COMPOSIO_AUTH_CONFIGS` JSON mapping app IDs (or aliases) to auth config IDs
- Optional `COMPOSIO_TOOLS_ENABLED=true`, `COMPOSIO_GMAIL_PROFILE_VERSION`,
  `COMPOSIO_TOOL_DAILY_LIMIT`, `COMPOSIO_BASE_URL`

Example (read-only scopes on the provider auth configs; add write scopes only for approved
workflows):

```json
{
  "gmail": "ac_gmail_read",
  "zohocrm": "ac_zoho_crm_read",
  "zohobookings": "ac_zoho_bookings_read",
  "zoho_books": "ac_zoho_books_read"
}
```

The `COMPOSIO_AUTH_CONFIGS` JSON can use canonical IDs (preferred) or provider aliases such
as `zoho`; normalization produces canonical keys internally. Unknown keys are ignored.

### Zoho MCP

- `MIZAN_INTEGRATION_PROVIDER=zoho-mcp` (explicit selection; fails closed if `ZOHO_MCP_URL`
  is absent even if Composio is configured)
- `ZOHO_MCP_URL` (also selects Zoho MCP when no explicit provider and no Composio config)
- `ZOHO_MCP_TOKEN` (only if the endpoint requires a bearer header)
- `ZOHO_OWNER_TENANT` (tenant that maps to the owner `owner` scope)
- Optional `ZOHO_MCP_CONNECTIONS` JSON `{ "<tenantId>": "<scope>" }` for client scopes

Selection order: explicit provider (must be fully configured, else disabled/none) -> Composio
when configured -> Zoho MCP when configured -> local mock outside production -> disabled.
`integrationStatus` reports booleans only and includes `zoho_mcp_configured`; it never
exposes the endpoint or token.

## 6. Safe retries and idempotency

Implemented in `src/integrations/safety.js` and wired into the Composio `execute` path:

- **Reads**: `withRetry` retries transient errors (HTTP 408/425/429/500/502/503/504,
  timeout/network/rate-limit codes) with exponential backoff, bounded to 1–5 attempts.
  Non-transient errors are not retried.
- **Writes / financial / outbound**: never auto-retried. `executeWithSafety` requires an
  idempotency key and uses a store to deduplicate concurrent and repeated calls, caching
  both success and failure outcomes for the TTL (default 24h, bounded entry count).
  `clear(key)` allows a deliberate post-reconciliation retry.
- **Composio wiring**: for a cataloged write, callers must include `idempotency_key` in the
  adapter payload; the key is stripped before the provider request. The store key is a
  SHA-256 fingerprint scoped by tenant ref, connected account, app, tool and caller key so
  tenants cannot collide. Missing keys fail with `400 idempotency_key_required`.
- **Fingerprints**: `requestFingerprint` canonicalizes arguments (stable key order) and
  hashes tenant/app/tool/arguments with SHA-256.
- **Sanitized errors**: `safeProviderError` keeps only a safe code, HTTP status and
  retryability flag; provider messages/bodies and credential-looking text are dropped.
- **Delete**: always refused with `403 delete_disabled`.

Limitation: the default idempotency store is in-memory per Worker isolate. It prevents
duplicate mutations within one process/isolate lifetime, but two isolates or a restart can
lose the dedupe record. A durable store (for example a D1 table or provider-side idempotency
keys) is required for a cross-isolate guarantee; `executeWithSafety` accepts an injected
`store` for that implementation. Zoho MCP writes remain governed by the capability layer's
explicit grant + approval checks and were not executed live.

## 7. Interfaces for other workstreams

`src/integrations/catalog.js` exports:

- `INTEGRATION_CATALOG`, `INTEGRATION_APPS`, `INTEGRATION_LIST`
- `canonicalAppId(value)`, `appById(id)`, `appForToolkit(slug)`, `appForTool(toolSlug)`
- `operationEffect(appId, toolSlug)`, `isToolAllowed(appId, toolSlug)`

`src/integrations/safety.js` exports:

- `isTransientError`, `safeProviderError`
- `withRetry(run, options)`
- `requestFingerprint({tenantId, appId, toolSlug, arguments, idempotencyKey})`
- `createIdempotencyStore({ttlMs, now, maxEntries})`
- `executeWithSafety({effect, key, run, store, retry})`

The integration adapter contract (`configuredApps`, `userRef`, `isOwned`, `safeLink`, `list`,
`link`, `complete`, `get`, `revoke`, `execute`) is unchanged. Business skill implementations
and Glass Box internals were not modified. Glass Box evidence remains metadata-only through
existing allowlists.

## 8. Local test evidence added

- `test/integrations-catalog.test.js`: catalog completeness, aliases, least-privilege scopes,
  read-only Zoho Bookings policy, fail-closed unknown operations/tools.
- `test/integrations-composio.test.js`: config normalization/aliases, ownership across real
  Zoho toolkit slug, read retry, write idempotency, no duplicate mutation, read-only/unknown
  blocking.
- `test/integrations-connections.test.js`: connection listing across 14 apps, Zoho toolkit
  mapping, connect/complete canonical IDs, local multi-app completion/ownership/execution,
  Zoho MCP connection listing, catalog-driven marketplace names.
- `test/integrations-safety.test.js`: bounded retries, retry amplification cap, write
  no-auto-retry, key requirement, dedupe and cached failure, TTL expiry, fingerprints,
  sanitized errors, delete refusal.
- `test/integrations-registry.test.js`: explicit/unconfigured selection, endpoint selection,
  Composio precedence, local gating, tenant scope bindings, status secrecy.
- `test/zoho-mcp-bookings.test.js` and `test/zoho-mcp-isolation.test.js`: Bookings read-only
  capabilities, mutation refusal before provider calls, connection listing via user ref/raw
  tenant, adapter capability configuration.

## 9. Configuration required before live claims

1. Provide test accounts and provider credentials; run live read probes for each cataloged
   app (Composio) and confirm scopes requested on each auth config.
2. Verify Zoho Bookings live provider tool names and scope behavior; confirm the read-only
   policy matches the connected server's actual tool names. Treat the MCP candidate names as
   unverified until the opt-in live probe is run with `ZOHO_MCP_URL`/credentials.
3. If cross-isolate write idempotency is required, implement and test a durable store (D1 or
   provider-side idempotency support) and pass it to `executeWithSafety`/`composioAdapter`.
4. Treat Meta permissions/App Review and Zoho Data Center / OAuth client setup as deployment
   configuration, not code changes.
