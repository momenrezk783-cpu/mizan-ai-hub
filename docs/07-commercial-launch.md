# Commercial launch runbook

## Repository audit and implementation

The existing service registry, tenants, hashed keys, usage events, derived counters, lead capture, admin authentication and site layout remain in use. Migration `0003_commercial.sql` adds verification and persistent sessions, payments, credit reservations, provider health and the Zoho outbox. The old monthly invoice table permits one invoice per tenant per period. Prepaid receipts and Zoho invoice references attach to each confirmed top-up instead.

The Hub advertises EGP 49, 149 and 499 packages and accepts custom top-ups from EGP 25 to 499. The default monthly spending cap is EGP 499. Customers can reduce or raise it within EGP 0–499. Values are integer micro-EGP internally and integer piastres at the processor. The model catalog lists separate input and output rates per million tokens. Token bounds and a per-request ceiling determine the reservation. The ledger and existing usage counters settle in a single D1 mutation after a valid provider response. Failed or expired requests release their reserves. Credit and provider activation are separate. Each provider route requires an enabled deployment, a recent successful inference probe and a current funding confirmation.

Hub accounts use a verified email as the commercial identity. Zoho CRM upserts the shared Contacts module by email. When `ZOHO_CRM_VOICE_FIELD` is configured, opted-in Hub customers set the designated Voice-interest field. The Hub links to Mizan Voice’s published site. Voice login, billing, runtime and ledgers remain independent. A reciprocal website placement or a shared sign-in requires separate Voice work.

The old chat URL continues to work with prepaid metering. Existing Hub tenants can retain their tenant ID, keys and usage by selecting **Link an existing Hub account**, supplying a valid legacy key and verifying the matching email before creating a separate verified Hub account. The `POST /v1/tenants` compatibility entry now starts email verification. Clients that depended on immediate key issuance must complete verification. Legacy plan records and the historical admin overview remain available. Use the commercial overview and EGP ledger for prepaid operations.

## Verified preview

`npm run preview` starts an isolated loopback preview using fixture credentials and an in-memory database. On supported Linux and macOS it uses Miniflare and workerd. The Alpine ARM workspace uses Node’s SQLite with the same HTTP handlers, migrations, transactions and constraints. The npm Workerd binary failed to start on this machine due to its glibc and address-space requirements. Use `MIZAN_PREVIEW_RUNTIME=workerd` to force a Workerd check in a compatible environment.

`npm run verify` verifies the original suite, the real SQL onboarding and billing paths, and HTTP fixtures for the Paymob and XPay adapter contracts. The local end-to-end evidence includes:

- A one-time verification link created a persistent session, denied a replay and preserved the existing tenant and key on a verified legacy upgrade.
- Checkout was blocked before an inference probe. The verified account then moved from `awaiting_provider` to `awaiting_credits`.
- A mismatched payment amount and an invalid signature credited nothing. Three deliveries of the correct signed EGP 49 callback credited EGP 49 once and moved the account to `active`.
- A 16-token fixture inference settled EGP 0.000056. Failed inference held and settled no charge. A concurrent burst stayed within the monthly limit. The original chat path and key revocation worked.
- Partial and full refund callbacks applied a monotonic debit. Replaying the original payment left the refund intact. Reconciliation compared wallet totals and holds against the underlying SQL rows.
- The invoice, customer notification, CRM contact and Desk tests exercise the local outbox with fixture responses. They do not constitute an external Zoho test.

## External configuration

Use secret bindings for tokens, signing secrets and the existing API key pepper. Keep the existing production pepper to retain working legacy keys. Do not load production credentials into a sandbox database.

| System | Required configuration |
|---|---|
| Cloudflare | Hub account and existing Worker access, an isolated D1 database ID for hosted sandbox, scoped Workers and D1 access, `API_KEY_PEPPER`, `ADMIN_TOKEN`, and an HTTPS `COMMERCIAL_ORIGIN` matching the customer and callback hostname |
| Paymob Egypt | `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_API_KEY`, `PAYMOB_HMAC_SECRET`, `PAYMOB_INTEGRATION_ID` for the correct EGP integration. Configure the processed callback at `/v1/webhooks/paymob` |
| XPay Egypt | `XPAY_SECRET_KEY`, `XPAY_WEBHOOK_SECRET`, and a test-mode webhook at `/v1/webhooks/xpay`. Subscribe to checkout completion and async success, plus applicable refund and charge events |
| Zoho OAuth | `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_REGION`. Scope it to Mail message creation, Invoice contacts and invoices and customer payments read/create, CRM Contacts upsert, and Desk ticket creation |
| Zoho Mail | `ZOHO_MAIL_ACCOUNT_ID` and approved `ZOHO_FROM_EMAIL`. Verify actual inbox delivery and link behavior |
| Zoho Invoice | `ZOHO_INVOICE_ORG_ID` and `ZOHO_EGP_CURRENCY_ID`. Validate currency, invoice numbering, PDFs and payment recording in an authorized test organization |
| Zoho CRM and Desk | `ZOHO_CRM_ENABLED=true`, optional boolean `ZOHO_CRM_VOICE_FIELD`, `ZOHO_DESK_ORG_ID`, `ZOHO_DESK_DEPARTMENT_ID`. Confirm Contacts deduplication and Desk’s contact and ticket rules |
| Inference | Workers AI binding for `workers-ai` or HTTPS `UPSTREAM_URL` and `UPSTREAM_API_KEY` for a compatible provider. Operator funding confirmation, successful probes and an approved `MODEL_CATALOG` are required |

Paymob and XPay signing and lookup use their documented production and sandbox API contracts. The sandbox and live keys must belong to the matching merchant mode. [Paymob intention API](https://developers.paymob.com/paymob-docs/intention-apis/create-intention) · [Paymob transaction lookup](https://developers.paymob.com/paymob-docs/developers/transaction-inquiry-apis/by-transaction-id) · [XPay hosted checkout](https://docs.xpay.app/en/integrate/integration-patterns/hosted-checkout) · [XPay webhook signatures](https://docs.xpay.app/en/integrate/webhooks/verifying-signatures)

Zoho uses direct REST integrations. Billing and Flow are unnecessary. Request `ZohoMail.messages.CREATE`, `ZohoInvoice.contacts.READ`, `ZohoInvoice.contacts.CREATE`, `ZohoInvoice.invoices.READ`, `ZohoInvoice.invoices.CREATE`, `ZohoInvoice.customerpayments.CREATE`, `ZohoCRM.modules.contacts.WRITE` and `Desk.tickets.CREATE`, subject to the account’s region and permissions. [Zoho Invoice OAuth](https://www.zoho.com/invoice/api/v3/oauth/) · [Zoho Mail API](https://www.zoho.com/mail/help/api/email-api.html) · [Zoho CRM upsert](https://www.zoho.com/crm/developer/docs/api/v8/upsert-records.html) · [Zoho Desk API](https://desk.zoho.com/DeskAPIDocument)

## Hosted merchant sandbox and live launch gates

1. Select the current Hub Worker and a separate D1 database for sandbox. The current Wrangler 3 dependency can build the Worker but cannot run the current Cloudflare Workers Previews workflow, which requires at least 4.135.0. Provisioning an isolated D1 database and upgrading Wrangler for that hosted flow need to be planned with the Cloudflare account owner. Never use the currently committed production D1 ID for payment sandbox writes. The commercial database pins its payment mode when first used. [Workers Previews setup](https://developers.cloudflare.com/workers/previews/get-started/) · [Preview resources and isolation](https://developers.cloudflare.com/workers/previews/resources/)
2. Apply all migrations to the isolated database. Use `COMMERCIAL_MODE=sandbox` with real test credentials and browser-reachable callback URLs. No sandbox payment credits carry into the live database.
3. Configure `MODEL_CATALOG` as an array of objects. Each object has `id`, integer `input` and `output` in micro-EGP per million tokens, `inputLimit` and `outputLimit`, and up to three ordered `routes`. Each route has `provider` (`workers-ai` or `compatible`) and the provider’s `model`. Set `DEFAULT_AI_MODEL` to the public catalog ID. Only configure alternate providers approved to process the same customer inputs. Set `INFERENCE_ENABLED=true` after funding is confirmed.
4. An operator checks quota and provider account funding, then calls `POST /v1/admin/commercial/funding` with `{"provider":"workers-ai","confirmed_until":<UNIX_SECONDS>}`. Funding confirmation expires within seven days and is separate from the live probe. This build has no direct provider credit-balance API integration. A confirmed route receives a small real inference probe every five minutes while enabled. A missing, failed or stale probe makes the route unavailable. Before enabling, verify that the exact deployed models reliably report prompt and completion usage.
5. Verify actual email receipt. Complete an EGP 25 or 49 transaction using each merchant’s sandbox checkout. Compare the credited amount, processor record, webhook and Zoho accounting entries. Exercise failed payment, replay, time-out recovery, declined refund and provider-side refunds. Confirm transaction fields, payment option fees, response timing and funding requirements before activating either processor in live mode.
6. Confirm pricing margins, VAT/fee handling, invoice and refund accounting, privacy terms, webhook delivery and the production deployment approval. Only after those checks use the live merchant credentials and set `PAYMENT_SALES_ENABLED=true` in the authorized production release. The repository’s existing GitHub workflow deploys pushes to `main`. Keep this implementation out of that deployment path until approved.

## Operations

- `GET /v1/admin/commercial/overview` reports payment, refund and outbox states, including wallet drift. `POST /v1/admin/commercial/reconcile` invokes the scheduled reconciliation on demand. It checks pending payments and refunds, closes expired holds, syncs Zoho jobs and retries recoverable work.
- `POST /v1/admin/commercial/topups/:id/refund` requests a single full refund and reserves its amount before calling the processor. Provider-confirmed partial and full refunds are reflected if issued externally. Ambiguous submissions retain their hold and require merchant-side investigation. Automatic merchant payouts and bank statement reconciliation are outside this implementation.
- The invoice job uses the top-up ID for Zoho lookup and checks existing payments before creating a confirmed record. Confirm Zoho credit-note or refund accounting separately. A refund flags its accounting job for review.
- Desk ticket creation and uncertain payment/refund outcomes can require review to avoid duplicates. Provider-side corrections and unresolved outbox results are visible in the commercial overview. No live credentials, payment, inference or Zoho organization were available for this delivery. No production release or cloud resource provisioning was performed.
