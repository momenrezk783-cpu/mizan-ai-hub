# Website Intelligence

Website Intelligence helps any public website become discoverable, understandable,
verifiable and usable by AI agents. It is a module inside Mizan AI Hub, not a separate
repository and not part of Mizan Voice or Mizan AI Management OS.

The product direction is: **Discover → Diagnose → Generate → Integrate → Verify → Monitor →
Improve**. Phase 1 delivers the HTTP-first half: discover, diagnose, generate, verify (what
HTTP can verify), with monitoring over repeated scans.

## What existed before this work

Audited on `main` at `915170b`:

| Area | Where | Reused as |
|---|---|---|
| Public AI visibility for this Hub's own site | `src/web/public-visibility.js`, `docs/ai-visibility.md` | Pattern only. That workstream serves *our* robots/llms/Markdown; it does not scan other sites. Nothing was duplicated. |
| API discovery for this Hub | `src/discovery/api.js` (`/.well-known/api-catalog`, `/openapi.json`, `/auth.md`) | The formats the scanner now understands as inputs on other sites. |
| Marketplace | `src/web/marketplace.js`, `src/commercial/marketplace.js` | Design conventions (bilingual page, inline script), and the Composio connection scaffolding a later GitHub adapter can follow. Unchanged. |
| MCP gateway | `src/services/mcp-gateway.js` | **Not reused as a runtime.** Its routes answer `501 not_implemented`; the MCP runtime does not exist. The scanner reports MCP discovery only and never treats this gateway as proof of MCP execution. |
| Auth, tenancy, rate limits | `src/lib/auth.js`, `src/commercial/accounts.js`, `rate_windows` | Reused: Website Intelligence routes use the verified customer session, so `tenant_id` comes from the session, never the body. |
| Storage | D1, `migrations/` | Extended with `0102_website_intelligence.sql`. |
| Glass Box pattern | `launch_glassbox_outbox`, `GET /v1/admin/commercial/glassbox-outbox` | Extended as `website_evidence`, tenant-scoped and sanitized. |

Gaps that this work closes: there was no scanner for third-party sites, no evidence model,
no readiness rubric, no WebMCP discovery, no artifact generation, and no browser-verification
statement.

## Components

All under `src/website-intelligence/`, kept logically separate:

| Component | File | Phase 1 status |
|---|---|---|
| Website Scanner | `scanner.js` | Implemented: HTTP-first, same-origin, robots-aware |
| Agent Readiness Engine | `readiness.js`, `contracts.js` | Implemented: 11 capabilities, fixed rubric |
| MCP server discovery | `mcp.js` | Implemented: declared metadata only |
| WebMCP discovery and engine | `webmcp.js` | Static discovery and validated templates only |
| Platform adapters | `platforms.js` | Readiness only; none configured |
| Browser verification | — | **Unavailable.** No browser infrastructure exists in this deployment. |
| Reports and artifacts | `artifacts.js` | Implemented: 5 artifact types, validated |
| Continuous monitoring | `store.js` (`previousScan`), history API | Implemented as scan history and deltas; no scheduled scans yet |
| Network boundary | `safe-fetch.js`, `resolve.js`, `site.js` | Implemented and tested |
| Routes | `routes.js` | `GET/POST /v1/account/website-intelligence`, `GET .../:id` |

## Capability states

Every capability is exactly one of:

`unavailable` · `failed` · `discovered` · `documented` · `implemented` · `tested` ·
`deployed` · `externally_verified`

The order is enforced in `contracts.js`. The engine's rules:

- Absent → `unavailable`. Present but invalid → `failed`.
- A valid declaration → `discovered` (MCP, A2A, commerce).
- A document that describes what it offers → `documented`.
- An HTTP exchange actually performed and working → `implemented` (sitemap, home page,
  Markdown negotiation, `llms.txt`).
- A scan **never** yields `tested`, `deployed` or `externally_verified` for the target's own
  capabilities. We do not run their tests, we are not an independent verifier, and a tool's
  runtime is only live if a protocol exchange proves it.

A declaration is not an implementation. The MCP report carries `runtime_verified: false`
because no MCP handshake is performed. WebMCP observations carry `execution: "unverified"`
because tool registration happens in a browser.

## WebMCP

Verified against the current W3C Web Machine Learning CG draft (10 December 2026):
the API is `document.modelContext` with `registerTool`, `getTools`, `executeTool` and
`waitForToolsUntil`. It is a browser JavaScript API with no discovery file, so over HTTP the
strongest honest statement is `documented`: an API reference was found in page source.
Browser-based discovery and authorized tool execution require browser infrastructure that
this deployment does not have (see below). Cloudflare is not involved in WebMCP at all; the
Cloudflare adapter is a separate, optional hosting-readiness entry.

## Security model

Website scanning is treated as an untrusted-input boundary (`safe-fetch.js`):

- **SSRF**: only `http`/`https`, ports 80/443, no embedded credentials. Every hostname must
  resolve to public addresses: loopback, private, link-local, CGNAT, multicast, reserved and
  documentation ranges are refused, as are IPv6 unique-local, link-local, multicast,
  IPv4-mapped and NAT64 addresses.
- **DNS rebinding**: addresses are checked before every hop; redirects are re-validated, and
  an off-origin redirect is refused. Residual risk: JavaScript cannot observe the address the
  platform actually connects to, so a hostile authoritative DNS server that answers the
  resolver differently from the target connection could still rebind. Deployments needing a
  hard guarantee must add an egress control. This is stated, not glossed over.
- **Redirects**: at most 5, re-checked each hop, off-site redirects refused inside a scan.
- **Resource limits**: 512 KiB per response, enforced while streaming; 10 s timeout per
  request; a fixed probe list; 3 sitemap documents; 500 sitemap entries.
- **Untrusted content**: no code from the target is executed. JSON is parsed, HTML is read
  with regular expressions and capped, and evidence excerpts are truncated and sanitized.
- **Tenant isolation**: every query takes `tenant_id` from a verified session; another
  tenant's scan id returns `404`.
- **Rate limits**: `wsi:<tenant>` 6 requests/minute; 10 scans per tenant per month.

`robots.txt` is honored as crawler policy for walked paths, and is never treated as a
security boundary.

## Glass Box evidence

Each scan appends sanitized events to `website_evidence`: `scan.initiated`,
`scan.sources_discovered` (probe count, discovered paths, failure count),
`scan.checks_executed` (capabilities, findings, overall state), `scan.completed`
(artifacts and validity), and `scan.failed` (an error code). Payloads are filtered to
primitives and short arrays, capped at 300 characters per string. No prompts, credentials or
response bodies are stored.

## Routes and data

- `POST /v1/account/website-intelligence` `{"url": "https://example.com"}` → `201`
  `{id, readiness}`.
- `GET /v1/account/website-intelligence` → recent scans for the tenant.
- `GET /v1/account/website-intelligence/:id` → scan, result, findings, artifacts, evidence
  and the previous scan of the same origin for comparison.
- Page: `GET /website-intelligence` (English and `?lang=ar`, RTL).

Tables (`0102_website_intelligence.sql`): `website_scans`, `website_findings`,
`website_artifacts`, `website_evidence`; each indexed by `(tenant_id, …)`.

## Generated artifacts

`llms.txt`, JSON-LD (`Organization` + `WebSite`), a minimal `robots.txt`, an OpenAPI 3.1
skeleton, and an A2A agent-card draft. Each is validated and stored with `valid` and
`problems`; an invalid artifact is shown as not ready. Artifacts are proposals: the scanner
never writes to the target site.

## Browser verification

`browser_verification: unavailable`. There is no browser in this deployment and none was
installed. Findings that would need one are marked `static_only` (WebMCP) or carry
`browser_unavailable` in the report limitations. Reusing the account's existing browser
infrastructure (for example Obscura) would need its environment to be inspected and approved
first; that is not available from this workspace.

## Acceptance tests (real scans)

Run on 2026-12-12 with the production URL targets, via the DNS-over-HTTPS resolver:

| Target | Probes | Failed probes | Overall | Score | Capabilities |
|---|---|---|---|---|---|
| `https://mizanconsult.com` | 22 | 0 | `unavailable` (weakest link) | 27/100 | discoverability `implemented`, content `implemented`, crawler `documented`, technical `implemented`, others `unavailable` |
| `https://ai.mizanconsult.com` | 21 | 0 | `unavailable` (weakest link) | 40/100 | discoverability `implemented`, content `implemented`, crawler `implemented`, API `documented`, auth `documented`, technical `implemented`, others `unavailable` |

Both scans discovered real resources (robots.txt, sitemap, `llms.txt` and API documents on
`ai.`, Markdown negotiation honored on `ai.`), every finding carries a source URL and
evidence, and all five generated artifacts validated. The overall state is the weakest
capability, so a site with no commerce or MCP profile reports `unavailable` overall even when
its core HTTP surface is healthy. Full JSON reports were produced during the run and are not
committed because they are point-in-time observations.

What was not tested against the live sites: the authenticated scan API (no production
credentials in this workspace). The same code path is covered end to end by
`test/website-intelligence.test.js` using the real SQLite preview runtime and injected
network.

## Limitations

- Browser verification, JavaScript-rendered content and WebMCP tool execution are not
  implemented.
- No MCP protocol handshake, so MCP stays at `discovered`.
- No GitHub integration yet: the Marketplace's Composio connections can authorize a GitHub
  account, but branch/PR generation needs a separate authorized implementation.
- DNS rebinding is mitigated, not eliminated, without an egress control.
- Platform adapters are readiness-only; none holds a credential or changes configuration.
- No scheduled monitoring: repeated scans are stored and compared, but nothing runs them on
  a timer yet.
