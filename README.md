# Mizan AI Hub

Mizan AI Hub provides a managed AI API for Egypt at **ai.mizanconsult.com**. Hub and Mizan Voice share the Mizan commercial brand. The Hub Worker owns its runtime, keys, D1 database and usage and credit ledgers.

**AI Freedom. Customer Control. Verifiable Accountability.** Mizan Core owns intelligence and
orchestration; AI Hub owns capability discovery, identity, entitlements and integration
governance; Glass Box provides accountability; Composio is optional, replaceable integration
infrastructure. Customer content is not stored, and no deployment option is advertised as
zero-access or air-gapped. See
[sovereignty](docs/13-customer-data-sovereignty.md) and the
[Composio dependency disclosure](docs/12-composio-dependency-disclosure.md).

## Local preview

```bash
npm install
npm run verify
npm run preview
```

Open `http://127.0.0.1:8787/account` from the computer running the preview. The preview uses an empty local database and simulates email verification, payment, inference and Zoho. Its data lasts for the life of the process. `MIZAN_PREVIEW_PORT` overrides the port. The preview uses Miniflare by default on supported systems and uses Node SQLite on Alpine with Node 22 or newer.

The checked-in Worker configuration runs in early-access mode. Follow the [commercial launch runbook](docs/07-commercial-launch.md) for credentials, payment sandbox verification, reconciliation and launch gates. Read the [original resource audit](docs/05-resource-audit.md) for the platform history.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Worker liveness |
| GET | `/v1/status` | Current model and checkout availability |
| GET | `/v1/services`, `/v1/pricing` | Catalog and EGP pricing |
| GET | `/v1/catalog` | Public OpenRouter model discovery and indicative EGP text-token quotes (not an entitlement) |
| POST | `/v1/early-access` | Register for early access from the website |
| POST | `/v1/account/login` | Request a verification or sign-in link |
| GET | `/v1/models` | List available models using a Hub API key |
| POST | `/v1/chat/completions` | OpenAI-compatible single-choice text chat using a Hub API key |
| POST | `/v1/ai/chat/completions` | Original chat endpoint |
| GET | `/v1/keys`, `/v1/usage` | Existing key listing and usage clients |
| GET | `/v1/admin/commercial/overview` | Credit, payment and integration reconciliation summary |
| GET/POST | `/v1/account/website-intelligence` | List or run a Website Intelligence scan (verified session) |
| GET | `/v1/account/website-intelligence/:id` | One scan with findings, artifacts and Glass Box evidence |

## Legal documents

The canonical Privacy Policy (`/privacy`) and Terms of Use (`/terms`) for Mizan Voice,
Mizan AI Hub and Mizan OS are served by this Worker, in Arabic by default and in English
with `?lang=en`. Their source is `src/legal/content.js`: facts come from the reviewed code,
and unresolved owner or legal decisions are marked in the text instead of being filled with
invented values. Other Mizan product sites link here rather than keeping their own copies.

[Website Intelligence](docs/website-intelligence.md) scans a public website over HTTP for
AI-agent readiness and generates validated artifacts. Browser verification is currently
unavailable and is reported as such.

Customers create and revoke API keys from a verified browser session. The dashboard at `/account` shows credit balances, top-ups, invoices, usage, limits and support requests. `/docs?lang=ar` and `/docs` cover the Arabic and English API workflows.

## Agent-facing API discovery

The Linkset at `/.well-known/api-catalog` and the public `Link` headers use
[RFC 9727](https://www.rfc-editor.org/rfc/rfc9727.html) and
[RFC 8288](https://www.rfc-editor.org/rfc/rfc8288.html). The catalog references the
public part of the runtime contract in `/openapi.json`; `/auth.md` documents
human-assisted key issuance, not automated agent registration. Account, operator,
payment and unverified tool-execution endpoints are not part of this catalog.
Existing public routes remain authoritative for current catalog and service
status. These standards documents are API Gate inputs for the future shared
public capability registry; they do not implement that separate Group 3 registry.

## Public model pricing

The public catalog reads OpenRouter model metadata without credentials or inference. Policy `egp-v1` uses a planning FX rate of EGP 60/USD, an input multiplier of 2.10 and an output multiplier of 2.05, rounded upward to whole EGP for prices at least EGP 1 per million tokens, otherwise to piastres. At the prior reference rates of USD 0.17/0.36 per million, the result is EGP 22/45. Actual provider prices can change. Dynamic, conditional, non-text and separately charged models require an individual quote. Quotes do not change the configured billing catalog, paid entitlements, provider limits or wallet state. The owner must approve FX, margins and route-specific worst-case costs before offering any additional model for paid inference.
