# Free provider discovery

Automated discovery of free AI providers from public, machine-readable catalogs.
Imported data is a **claim, not truth**: nothing is published to customers until an
operator validates it.

## Sources

| Source | Kind | URL | Status |
|---|---|---|---|
| Free Inference (`surendranb/free-inference`) | `free_inference` | `https://freeinference.dev/data/providers.json` (validated against `data/schema.json`) | **integrated, imported only** |

"Imported only" means the data is fetched, schema-validated and stored with its evidence
URLs; it is **not independently verified** by Mizan. Upstream's own `verified` dates and
`verified_method` values are stored as upstream claims and shown as such.

Adding a source means writing one adapter in `src/commercial/discovery/` (see
`source.js` for the interface) and listing it in `activeSources()` in `run.js`. Nothing in
the sync engine is source-specific.

## Data model (migration `0106`)

Free access classification and connection method are **independent dimensions**:

- `free_access_type`: `free_api`, `free_website_only`, `trial_credits`, `promo`
- `connection_method`: `oauth`, `own_api_key`, `direct_signup`, `external_only`

`trial_credits` and `promo` are never presented as permanent free inference. A web-only
channel is classified `free_website_only` + `external_only` even if upstream labels it
"free".

Privacy and retention are stored separately (`training_policy`, `retention_policy`) and stay
NULL when unknown. Upstream policy claims are not treated as verified.

## Synchronization

- Runs in the existing Cloudflare Worker `scheduled()` handler: cron `17 3 * * *` (daily).
- One bounded run per source with a timeout; a failing source never stops the others.
- **Fail-safe**: a failed, invalid or partial fetch throws before any write, so the last
  known-good catalog is untouched; only the source row records the failure.
- **Never destructive**: an upstream removal marks the provider `removed_upstream` and
  disables it instead of deleting it, and history is kept in `free_provider_history`.
- **Operator decisions win**: `mizan_enabled`, `mizan_approved`, `mizan_note` and
  `verification` are never overwritten by upstream data.
- An incremental sync only updates providers whose content hash changed.

## Visibility

- Customer-visible (`GET /v1/free/providers`, unauthenticated, tenant-independent):
  a provider must be `verification = 'validated'` **and** approved **and** enabled.
  Entries are grouped by `free_access_type`; website-only entries direct users to the
  provider and state that Mizan does not provide inference for them.
- Admin-only (`GET /v1/admin/free-sources`, operator token): everything, including
  pending-review and disabled entries, plus source health and summaries.

## Operator actions

`POST /v1/admin/free-sources/sync` runs a manual synchronization.
`POST /v1/admin/free-sources/:providerId` with `{ action: enable|disable|approve|reject|note }`
records a decision (audited in `free_provider_history`).

## Remaining work to enable fully automatic discovery

- Additional source adapters (official provider catalogs, pricing docs, GitHub releases).
- Evidence-backed verification (an automated check that a documented URL still states the
  free tier) before entries can leave `pending_review` automatically.
- Live third-party inference probes were deliberately **not** performed in this phase.
- Catalog field-level review: upstream `status`, `failure_streak` and model limits are
  imported as claims.
