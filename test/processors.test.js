import test from "node:test";
import assert from "node:assert/strict";
import { processor } from "../src/commercial/processors.js";
import { mac, now } from "../src/commercial/shared.js";

const topup = { id: "top_fixture", provider_order: "cs_test_1", provider_payment: "pi_test_1", piastres: 2500 };
const origin = "https://mizan-preview.example";
const customer = { email: "test@example.test" };

test("XPay sandbox adapter verifies raw signatures and reads current settlement and refunds", async (t) => {
  const secret = "xpay-fixture-secret";
  const env = { COMMERCIAL_MODE: "sandbox", XPAY_SECRET_KEY: "sk_test_fixture", XPAY_WEBHOOK_SECRET: secret };
  const adapter = processor(env, "xpay");
  assert.equal(processor({ ...env, XPAY_SECRET_KEY: "sk_live_fixture" }, "xpay"), null);
  const sent = [];
  let refundStatus = "succeeded";
  let refundFailure = null;
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    sent.push({ url, ...options });
    if (url.endsWith("/refunds") || url.includes("/refunds/")) return Response.json({
      id: "re_test_1", paymentIntentId: "pi_test_1", amount: 2500, status: refundStatus,
      failureCode: refundFailure,
    });
    return Response.json({
      id: "cs_test_1", livemode: false, amountTotal: 2500, currency: "EGP", url: "https://checkout.xpay.app/c/cs_test_1",
      metadata: { mizan_topup: "top_fixture" }, paymentStatus: "paid",
      paymentIntent: { id: "pi_test_1", status: "SUCCEEDED", amountReceived: 2500,
        latestCharge: { captured: true, amountCaptured: 2500, amountRefunded: 0 } },
    });
  });
  const created = await adapter.create(topup, customer, origin);
  assert.equal(created.order, topup.provider_order);
  assert.equal(sent[0].headers["idempotency-key"], topup.id);
  assert.equal(JSON.parse(sent[0].body).lineItems[0].priceData.unitAmount, 2500);
  assert.equal((await adapter.lookup(topup)).paid, true);
  const payload = JSON.stringify({ data: { object: { object: "checkout.session", id: topup.provider_order } } });
  const stamp = now();
  const signature = await mac(secret, stamp + "." + payload);
  const request = new Request(origin + "/v1/webhooks/xpay", {
    headers: { "xpay-signature": "t=" + stamp + ",v1=" + signature },
  });
  assert.equal((await adapter.verify(request, payload)).order, topup.provider_order);
  await assert.rejects(adapter.verify(request, payload + " "), { code: "invalid_signature" });
  assert.deepEqual(await adapter.refund(topup), { id: "re_test_1", failed: false });
  refundStatus = "FAILED";
  assert.equal((await adapter.refund(topup)).failed, true);
  refundFailure = "unknown";
  assert.equal((await adapter.refund(topup)).failed, false);
  assert.equal((await adapter.refundStatus(topup, "re_test_1")).failed, false);
  assert.equal(sent.find((entry) => entry.url.endsWith("/refunds")).headers["idempotency-key"], "refund-" + topup.id);
  assert.equal(fetch.mock.callCount(), 6);
});

test("Paymob sandbox adapter authenticates, verifies transaction HMAC, and inquires independently", async (t) => {
  const secret = "paymob-fixture-hmac";
  const env = {
    COMMERCIAL_MODE: "sandbox", PAYMOB_SECRET_KEY: "sk_test_fixture", PAYMOB_PUBLIC_KEY: "pk_test_fixture",
    PAYMOB_API_KEY: "fixture-api-key", PAYMOB_INTEGRATION_ID: "123", PAYMOB_HMAC_SECRET: secret,
  };
  const adapter = processor(env, "paymob");
  const order = { ...topup, provider_order: "456", provider_payment: "789" };
  const tx = {
    amount_cents: 2500, created_at: "2026-12-04", currency: "EGP", error_occured: false,
    has_parent_transaction: false, id: 789, integration_id: 123, is_3d_secure: true, is_auth: false,
    is_capture: false, is_refunded: false, is_standalone_payment: true, is_voided: false,
    order: { id: 456, merchant_order_id: order.id }, owner: 1024, pending: false,
    source_data: { pan: "1234", sub_type: "MasterCard", type: "card" }, success: true,
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/v1/intention/")) {
      assert.equal(options.headers.authorization, "Token sk_test_fixture");
      assert.equal(JSON.parse(options.body).special_reference, order.id);
      assert.equal(JSON.parse(options.body).billing_data.country, "EGY");
      return Response.json({ intention_order_id: 456, client_secret: "sandbox-fixture" });
    }
    if (url.endsWith("/api/auth/tokens")) return Response.json({ token: "sandbox-auth" });
    assert.equal(url.endsWith("/api/acceptance/transactions/789"), true);
    assert.equal(options.headers.authorization, "Bearer sandbox-auth");
    return Response.json({ ...tx, is_live: false, refunded_amount_cents: 0 });
  });
  const initialized = await adapter.create(order, customer, origin, {
    first_name: "Test", last_name: "Name", phone: "+201000000000", city: "Cairo", street: "Test St", building: "1",
  });
  assert.equal(initialized.order, "456");
  const hmacInput = "25002026-12-04EGPfalsefalse789123truefalsefalsefalsetruefalse4561024false1234MasterCardcardtrue";
  const hmac = await mac(secret, hmacInput, "SHA-512");
  const req = new Request(origin + "/v1/webhooks/paymob?hmac=" + hmac);
  const event = (obj) => JSON.stringify({ type: "TRANSACTION", obj });
  assert.deepEqual(await adapter.verify(req, event(tx)), { order: "456", payment: "789" });
  await assert.rejects(adapter.verify(req, event({ ...tx, amount_cents: 5000 })), { code: "invalid_signature" });
  const wallet = { ...tx, owner: null, source_data: { pan: null, sub_type: null, type: "wallet" } };
  const walletHmac = await mac(secret,
    "25002026-12-04EGPfalsefalse789123truefalsefalsefalsetruefalse456falsewallettrue", "SHA-512");
  const walletReq = new Request(origin + "/v1/webhooks/paymob?hmac=" + walletHmac);
  assert.deepEqual(await adapter.verify(walletReq, event(wallet)), { order: "456", payment: "789" });
  const settled = await adapter.lookup(order, { payment: "789" });
  assert.equal(settled.paid, true);
  assert.equal(settled.amount, 2500);
});
