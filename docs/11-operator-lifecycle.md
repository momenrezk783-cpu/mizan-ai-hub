# Operator lifecycle — successor to PR #5

Open /admin/commercial in a managed environment. The static shell contains no data; existing admin bearer authentication protects each operation. The owner token remains in page memory, clears on lock/navigation, and is never embedded in HTML. Account lookup is limited to the first 100 active verified accounts. All confirmation actions record facts; no automatic money transfer. A funded inference probe can incur charges and requires separate operator confirmation.

## Owner readiness (do not activate or fund during development)
- Confirm Egyptian wallet issuer permits business payments, limits, fees, receipt and refund ability. Set MANUAL_WALLET_NUMBER securely as a Worker secret.
- OpenRouter account and minimum top-up are owner-reported. Confirm actual FX, fee, eligible endpoint, commercial terms and bounded non-resetting key; see docs/10.
- Confirm separate cash refund reserve or demonstrably refundable funding before accepting payment. Retain current cap until verified economics justify revision.
- Verify login email delivery and actual provider access with authorization; never expose secrets.
- Keep live flags off; no preview deployment or restoration of automatic Cloudflare builds.

## Original sequential pilot design (superseded by revision below)
Never delete or overwrite offers referenced by the credit ledger, inference or Glass Box. Migrate singleton to immutable historical offers with a single open pilot pointer/unique constraint; close only when no held reservations or unresolved refunds remain and credits/funding are reconciled. New offer requires independently bounded capacity or proven isolated remaining allocation. Preserve old references, canonical mappings, tenant isolation and audit history. Replenishment requires separate explicit policy and tests, not resetting exposure. This initial design is superseded by migration 0006 below. Actual login delivery, funding and live inference remain unverified.

## Implemented sequential cycle (revision)
Migration 0006 preserves legacy rows and references, copies them into an additive cycle table, and allows one open cycle at a time. Close only cancelled/refund-requested/suspended or never-accepted expired offers, after full refund or complete consumption, zero wallet balance/reservations, no unresolved refund, and no recent in-flight probe. Owner must independently reconcile late transfers and retire prior provider key. New cycle requires fresh isolated capacity with unique hashed upstream key, no raw secret persisted. Existing funded legacy offers with no bound key fail closed and require explicit reconciliation before closure. Unused post-use partial refunds, automatic renewal, and multiple simultaneous customers are not implemented. No external deployment.

The regression test covers refund closure, history retention, rejection of a concurrent second offer and reuse of the prior provider key, and new isolated capacity without automatic activation. CI verification is pending.

## Multi-tenant revision
Migration 0007 permits one open cycle per tenant. An owner-attested funded pool binds the current dedicated upstream key fingerprint and unique funding reference to an immutable aggregate ceiling and expiry. Allocate per-cycle only after settled payment; historical allocations and exposure never reset or get reclaimed, even after closure. Rotating keys while another pool still has open allocated cycles is rejected. Per-cycle probes are explicit and scoped; automatic paid live probes are disabled. The admin must select the tenant and cycle and record evidence. Legacy funded cycles with no pool fail closed, require explicit reconciliation; no real funds or deployment. The existing hard offer maximum and initial $5 key cap remain. Replenishment after usage/partial refunds and live delivery remain further work.

The multi-tenant contention fixture races two 600-unit allocations against a 1000-unit pool, grants only one, then allocates the remainder to the other; both tenants activate on synthetic probe evidence, hold their own balances, and cannot use another tenant's cycle or canonical identity. New code and tests must pass CI before acceptance. Paid probes are explicit; no cron-funded live probes are run, so production needs an owner-approved bounded health-refresh policy before launch.
