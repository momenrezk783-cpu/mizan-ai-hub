import { fail, json, requireString } from "../lib/http.js";
import { modelStatus } from "./inference.js";
import { paymentMode, processor } from "./processors.js";
import { bodyJson, commercialOrigin, fixture, id, limitedText, mac, minimum, now, PIASTRE, rate, s } from "./shared.js";
import { zohoReady } from "./zoho.js";
import { preorderAllowed } from "./launch.js";

export async function topupOptions(env, catalog, tenantId) {
  const mode = paymentMode(env);
  const health = catalog ?? await modelStatus(env);
  if (!mode) return [];
  if (mode === "live") {
    if (!tenantId || !(await preorderAllowed(env, tenantId, undefined, true))) return [];
  } else if (!health.some((model) => model.available)) return [];
  if (mode === "live" && (env.PAYMENT_SALES_ENABLED !== "true" || !zohoReady(env, "invoice"))) return [];
  if (mode !== "fixture" && (!commercialOrigin(env) || !zohoReady(env, "mail"))) return [];
  return (mode === "fixture" ? ["fixture"] : mode === "live" ? ["paymob"] : ["paymob", "xpay"]).filter((name) => processor(env, name));
}

function billingData(body, provider) {
  if (provider !== "paymob") return {};
  const billing = Object.fromEntries(["first_name", "last_name", "phone", "city", "street", "building"].map(
    (key) => [key, requireString(body, key, { maxLength: 100 })],
  ));
  if (!/^\+20\d{9,10}$/.test(billing.phone)) throw fail(400, "invalid_phone", "Enter an Egyptian phone number starting with +20.");
  return billing;
}

export async function createTopup({ env, request, account, url }) {
  const db = env.DB;
  await rate(db, "checkout:" + account.id, 10, 900);
  const body = await bodyJson(request, 8192);
  const key = request.headers.get("idempotency-key");
  if (!key || !/^[\w-]{16,100}$/.test(key)) throw fail(400, "idempotency_required", "Supply an Idempotency-Key for checkout.");
  const amount = body.piastres;
  if (!Number.isSafeInteger(amount) || amount < minimum || amount > 49900) {
    throw fail(400, "invalid_amount", "Choose a top-up between EGP 25 and EGP 499.");
  }
  const provider = requireString(body, "provider", { maxLength: 20 });
  const mode = paymentMode(env);
  const current = await s(db, "SELECT * FROM credit_topups WHERE tenant_id = ? AND idem_key = ?", account.id, key).first();
  if (current) {
    if (mode === "live" && ["creating","pending"].includes(current.state) && !(await preorderAllowed(env,account.id,amount,true))) throw fail(409,"offer_unavailable","The offer is no longer payable.");
    const response = existingCheckout(current, { amount, provider, mode });
    if (provider !== "xpay" || current.state !== "creating" || current.created_at < now() - 3600 ||
       !(await topupOptions(env, undefined, account.id)).includes(provider)) return response;
    const retry = await s(db, `UPDATE credit_topups SET checked_at = ?
      WHERE id = ? AND state = 'creating' AND checked_at < ? RETURNING *`, now(), current.id, now() - 20).first();
    if (!retry) return response;
    return openCheckout({ env, db, provider, topup: retry, account, url, billing: {} });
  }
  const offer = mode === "live" ? await preorderAllowed(env, account.id, amount) : null;
  if (mode === "live" && !offer) throw fail(409,"offer_required","Accept the exact launch offer before payment.");
  const allowed = await topupOptions(env, undefined, account.id);
  if (!allowed.includes(provider)) throw fail(503, "checkout_unavailable", "Checkout is unavailable. You can register for early access.");
  const billing = billingData(body, provider);
  const topup = await s(db, `INSERT INTO credit_topups (id, tenant_id, idem_key, provider, mode, piastres, checked_at, cycle_offer_id)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?
    WHERE (? IS NULL OR EXISTS (SELECT 1 FROM launch_cycle o WHERE o.id=? AND o.closed_at IS NULL AND o.state='accepted' AND o.activation_deadline>unixepoch()))
    AND (SELECT COUNT(*) FROM credit_topups WHERE tenant_id = ? AND state IN ('creating','pending')
           AND created_at > ?) < 4
    ON CONFLICT (tenant_id, idem_key) DO NOTHING RETURNING *`,
  id("top_"), account.id, key, provider, mode, amount, now(), offer?.id ?? null, offer?.id ?? null, offer?.id ?? null, account.id, now() - 86400).first().catch(error => {
    if (String(error).includes("UNIQUE constraint failed: credit_topups.cycle_offer_id")) throw fail(409,"offer_already_used","An order already exists for this offer.");
    throw error;
  });
  if (!topup) {
    const previous = await s(db, "SELECT * FROM credit_topups WHERE tenant_id = ? AND idem_key = ?", account.id, key).first();
    if (previous) return existingCheckout(previous, { amount, provider, mode });
    throw fail(429, "too_many_checkouts", "Complete or wait for an existing checkout.");
  }
  return openCheckout({ env, db, provider, topup, account, url, billing });
}

async function openCheckout({ env, db, provider, topup, account, url, billing }) {
  const { mode, piastres: amount } = topup;
  try {
    const checkout = await processor(env, provider).create(topup, account, commercialOrigin(env) || url.origin, billing);
    if (!checkout.order) throw new Error("Provider checkout reference missing");
    const stored = await s(db, `UPDATE credit_topups SET provider_order = ?, checkout_url = ?,
      state = CASE WHEN state = 'creating' THEN 'pending' ELSE state END
      WHERE id = ? AND tenant_id = ? AND (provider_order IS NULL OR provider_order = ?) RETURNING *`,
    checkout.order, checkout.url, topup.id, account.id, checkout.order).first();
    if (!stored) throw new Error("Provider checkout reference conflict");
    return existingCheckout(stored, { amount, provider, mode }, 201);
  } catch {
    return json({ id: topup.id, state: "creating", checkout_url: null, mode }, { status: 202 });
  }
}

function existingCheckout(topup, { amount, provider, mode }, status = 200) {
  if (topup.piastres !== amount || topup.provider !== provider || topup.mode !== mode) {
    throw fail(409, "idempotency_conflict", "This key is already assigned to a different checkout request.");
  }
  return json({ id: topup.id, state: topup.state, mode, checkout_url: topup.state === "pending" ? topup.checkout_url : null },
    { status: topup.state === "creating" ? 202 : status });
}

async function applyPayment(db, topup, result) {
  if (!result) return;
  if (!result.order || (topup.provider_order && topup.provider_order !== result.order)) return;
  if (result.expired && !result.paid) {
    await s(db, `UPDATE credit_topups SET state = 'expired'
      WHERE id = ? AND tenant_id = ? AND state IN ('creating','pending')`, topup.id, topup.tenant_id).run();
    return;
  }
  if (result.currency !== "EGP" || result.amount !== topup.piastres || !result.paid || !result.payment ||
    !Number.isSafeInteger(result.refunded) || result.refunded < 0 || result.refunded > topup.piastres) return;

  if (topup.provider_payment && topup.provider_payment !== result.payment) {
    await s(db, "UPDATE credit_topups SET state = 'review' WHERE id = ? AND tenant_id = ?", topup.id, topup.tenant_id).run();
    return;
  }
  const observed = Date.parse(result.paidAt);
  const paidAt = Number.isFinite(observed) && observed > 0 && observed < Date.now() + 300_000
    ? Math.floor(observed / 1000) : now();
  const target = result.refunded === topup.piastres ? "refunded" :
    result.refunded > 0 ? "partially_refunded" : "paid";
  await db.batch([
    s(db, `UPDATE credit_topups SET state = 'paid', provider_order = ?, provider_payment = ?, paid_at = ?
      WHERE id = ? AND tenant_id = ? AND state IN ('creating','pending','expired')
      AND (provider_order IS NULL OR provider_order = ?)`,
    result.order, result.payment, paidAt, topup.id, topup.tenant_id, result.order),
    s(db, `UPDATE credit_topups SET state = ?, return_from_refund = ?
      WHERE id = ? AND tenant_id = ? AND provider_order = ? AND provider_payment = ?
        AND return_from_refund < ? AND paid_at IS NOT NULL`,
    target, result.refunded, topup.id, topup.tenant_id, result.order, result.payment, result.refunded),
    s(db, `UPDATE credit_topups SET state = 'review'
      WHERE id = ? AND tenant_id = ? AND provider_order = ? AND paid_at IS NOT NULL
        AND (provider_payment <> ? OR ? = 1)`,
    topup.id, topup.tenant_id, result.order, result.payment, Number(Boolean(result.review))),
  ]);
}

export async function webhook({ request, env, provider }) {
  const adapter = processor(env, provider);
  if (!adapter) throw fail(404, "provider_unavailable", "Payment provider is unavailable.");
  const hint = await adapter.verify(request, await limitedText(request, 131072));
  if (!hint?.order && !hint?.knownPayment) return json({ received: true });
  const db = env.DB;
  const topup = await s(db, `SELECT * FROM credit_topups WHERE provider = ? AND mode = ?
    AND (provider_payment = ? OR provider_order = ? OR (provider_order IS NULL AND id = ?))`,
  provider, paymentMode(env), hint.knownPayment ?? "", hint.order ?? "", hint.internal ?? "").first();
  if (!topup) {
    if (provider === "paymob") throw fail(503, "checkout_unmatched", "The payment could not yet be matched.");
    return json({ received: true });
  }
  try {
    await applyPayment(db, topup, await adapter.lookup(topup, hint));
  } catch {
    throw fail(503, "payment_verification_pending", "Payment confirmation is pending reconciliation.");
  }
  return json({ received: true });
}

export async function refundTopup({ env, topupId }) {
  const db = env.DB;
  const topup = await s(db, "SELECT * FROM credit_topups WHERE id = ? AND mode = ?", topupId, paymentMode(env)).first();
  const adapter = topup && processor(env, topup.provider);
  if (!adapter) throw fail(404, "topup_not_found", "Top-up not found for this environment.");
  const previous = await s(db, "SELECT state FROM credit_refunds WHERE topup_id = ?", topupId).first();
  if (previous) return json({ id: topupId, refund_state: previous.state }, { status: 202 });
  const hold = await s(db, `INSERT INTO credit_refunds (topup_id, tenant_id, piastres)
    SELECT p.id, p.tenant_id, p.piastres FROM credit_topups p JOIN credit_wallets w ON w.tenant_id = p.tenant_id
    WHERE p.id = ? AND p.state = 'paid' AND w.balance - w.reserved >= p.piastres * ?
    ON CONFLICT (topup_id) DO NOTHING RETURNING topup_id`, topupId, PIASTRE).first();
  if (!hold) {
    const concurrent = await s(db, "SELECT state FROM credit_refunds WHERE topup_id = ?", topupId).first();
    if (concurrent) return json({ id: topupId, refund_state: concurrent.state }, { status: 202 });
    throw fail(409, "refund_unavailable", "A full refund requires the original amount to remain available.");
  }
  try {
    const result = await adapter.refund(topup);
    await recordRefund(db, topupId, result);
    await applyPayment(db, topup, await adapter.lookup(topup));
  } catch {
    await s(db, `UPDATE credit_refunds SET state = 'review' WHERE topup_id = ? AND state = 'submitting'`, topupId).run();
  }
  const state = await s(db, "SELECT state FROM credit_refunds WHERE topup_id = ?", topupId).first();
  return json({ id: topupId, refund_state: state.state }, { status: 202 });
}

async function recordRefund(db, topupId, result) {
  await s(db, `UPDATE credit_refunds SET provider_refund = ?,
    state = CASE WHEN ? = 1 THEN 'failed' ELSE state END
    WHERE topup_id = ? AND state IN ('submitting','review')`, result.id, Number(Boolean(result.failed)), topupId).run();
}

export async function reconcilePayments(env) {
  const mode = paymentMode(env);
  if (!mode || mode === "fixture") return 0;
  const db = env.DB;
  const time = now();
  const { results } = await s(db, `SELECT * FROM credit_topups
    WHERE mode = ? AND state IN ('creating','pending','expired','paid','partially_refunded','review')
    AND checked_at < ? AND (created_at > ? OR state = 'review' OR EXISTS (
      SELECT 1 FROM credit_refunds r WHERE r.topup_id = credit_topups.id AND r.state IN ('submitting','review')))
    ORDER BY checked_at LIMIT 5`, mode, time - 120, time - 180 * 86400).all();
  let checked = 0;
  for (const topup of results) {
    const adapter = processor(env, topup.provider);
    if (!adapter) continue;
    const claimed = await s(db, `UPDATE credit_topups SET checked_at = ?
      WHERE id = ? AND checked_at = ? RETURNING id`, time, topup.id, topup.checked_at).first();
    if (!claimed) continue;
    try {
      await applyPayment(db, topup, await adapter.lookup(topup));
      if (adapter.refundStatus) {
        const refund = await s(db, `SELECT provider_refund FROM credit_refunds
          WHERE topup_id = ? AND state IN ('submitting','review')`, topup.id).first();
        if (refund?.provider_refund) await recordRefund(db, topup.id, await adapter.refundStatus(topup, refund.provider_refund));
      }
      checked += 1;
    } catch {
      // A later run checks the payment again. No financial state changes on network errors.
    }
    await s(db, `UPDATE credit_topups SET state = 'expired'
      WHERE id = ? AND state IN ('creating','pending') AND created_at < ?`, topup.id, time - 86400).run();
  }
  await s(db, `UPDATE credit_refunds SET state = 'review' WHERE state = 'submitting'
    AND created_at < ?`, time - 86400).run();
  return checked;
}

export async function confirmFixtureTopup({ env, request, account, url }) {
  if (!fixture(env)) throw fail(404, "not_found", "This route is available only in the local fixture preview.");
  const topupId = requireString(await bodyJson(request, 4096), "id", { maxLength: 40 });
  const topup = await s(env.DB, `SELECT id, piastres FROM credit_topups
    WHERE tenant_id = ? AND id = ? AND mode = 'fixture' AND state = 'pending'`, account.id, topupId).first();
  if (!topup) throw fail(404, "topup_not_found", "No pending fixture checkout exists for this account.");
  const raw = JSON.stringify({ id: topup.id, piastres: topup.piastres, currency: "EGP", paid: true });
  const signature = await mac(env.FIXTURE_WEBHOOK_SECRET, raw);
  const callback = new Request(new URL("/v1/webhooks/fixture", url), {
    method: "POST", body: raw, headers: { "x-fixture-signature": signature },
  });
  return webhook({ env, request: callback, provider: "fixture" });
}
