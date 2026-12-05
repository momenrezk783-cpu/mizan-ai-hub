import { fail } from "../lib/http.js";
import { timingSafeEqual } from "../lib/keys.js";
import { external, fixture, mac, now } from "./shared.js";

const paymobBase = "https://accept.paymob.com";
const xpayBase = "https://api.xpay.app";
const paymobFields = [
  "amount_cents", "created_at", "currency", "error_occured", "has_parent_transaction", "id",
  "integration_id", "is_3d_secure", "is_auth", "is_capture", "is_refunded", "is_standalone_payment",
  "is_voided", "order.id", "owner", "pending", "source_data.pan", "source_data.sub_type",
  "source_data.type", "success",
];

export function paymentMode(env) {
  if (fixture(env)) return "fixture";
  if (env.COMMERCIAL_MODE === "sandbox") return "sandbox";
  if (env.COMMERCIAL_MODE === "live") return "live";
  return null;
}

function keyMatches(secret, mode) {
  return typeof secret === "string" && secret.startsWith(mode === "live" ? "sk_live_" : "sk_test_");
}

function reference(value) {
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  if (typeof value === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(value)) return value;
  return null;
}

function signed(signature, expected) {
  if (!signature || !timingSafeEqual(signature.toLowerCase(), expected)) {
    throw fail(401, "invalid_signature", "Webhook signature is invalid.");
  }
}

function timeSignature(header) {
  const parts = new Map((header || "").split(",").map((item) => item.trim().split("=")));
  const stamp = parts.get("t");
  const signature = parts.get("v1");
  if (!/^\d{10}$/.test(stamp || "") || Math.abs(now() - Number(stamp)) > 300) {
    throw fail(401, "invalid_signature", "Webhook signature expired or invalid.");
  }
  return { stamp, signature };
}

function webhookJson(raw) {
  try { return JSON.parse(raw); } catch { throw fail(400, "invalid_webhook", "Invalid webhook body."); }
}

function hosted(url, host) {
  const value = new URL(url);
  if (value.origin !== host || value.username || value.password) throw new Error("Invalid hosted checkout URL");
  return value.href;
}

function xpay(env, mode) {
  const auth = { authorization: "Bearer " + env.XPAY_SECRET_KEY };
  return {
    async create(topup, customer, origin) {
      const result = await external(xpayBase + "/checkout/sessions", {
        method: "POST", headers: { ...auth, "idempotency-key": topup.id },
        body: {
          afterCompletion: { type: "redirect", redirect: { url: origin + "/account" } },
          cancelUrl: origin + "/account",
          lineItems: [{ priceData: { currency: "EGP", unitAmount: topup.piastres,
            productData: { name: "Mizan AI Hub prepaid credits" } }, quantity: 1 }],
          metadata: { mizan_topup: topup.id },
        },
      });
      if (result.livemode !== (mode === "live") || result.currency !== "EGP" || result.amountTotal !== topup.piastres) {
        throw new Error("XPay checkout does not match the request");
      }
      return { order: reference(result.id), url: hosted(result.url, "https://checkout.xpay.app") };
    },
    async verify(request, raw) {
      const { stamp, signature } = timeSignature(request.headers.get("xpay-signature"));
      signed(signature, await mac(env.XPAY_WEBHOOK_SECRET, stamp + "." + raw));
      const event = webhookJson(raw);
      const object = event?.data?.object;
      if (object?.object === "checkout.session") return { order: reference(object.id), internal: reference(object.metadata?.mizan_topup) };
      if (object?.object === "refund" || object?.object === "charge") {
        return { knownPayment: reference(object.paymentIntentId) };
      }
      return null;
    },
    async lookup(topup, hint) {
      const order = topup.provider_order || hint?.order;
      if (!order) return null;
      const session = await external(xpayBase + "/checkout/sessions/" + encodeURIComponent(order), { headers: auth });
      if (session.metadata?.mizan_topup !== topup.id || session.livemode !== (mode === "live")) return null;
      const intent = session.paymentIntent;
      const charge = intent?.latestCharge;
      const paid = session.paymentStatus === "paid" && intent?.status === "SUCCEEDED" &&
        intent.amountReceived === topup.piastres && charge?.captured === true && charge.amountCaptured === topup.piastres;
      return { order: reference(session.id), payment: reference(intent?.id), currency: session.currency,
        amount: session.amountTotal, paid, paidAt: charge?.capturedAt, refunded: charge?.amountRefunded ?? 0,
        review: charge?.disputed === true, expired: session.status === "expired" };
    },
    async refund(topup) {
      const result = await external(xpayBase + "/refunds", {
        method: "POST", headers: { ...auth, "idempotency-key": "refund-" + topup.id },
        body: { paymentIntentId: topup.provider_payment, amount: topup.piastres, reason: "REQUESTED_BY_CUSTOMER" },
      });
      return xpayRefundResult(topup, result);
    },
    async refundStatus(topup, refundId) {
      const result = await external(xpayBase + "/refunds/" + encodeURIComponent(refundId), { headers: auth });
      return xpayRefundResult(topup, result);
    },
  };
}

function xpayRefundResult(topup, result) {
  if (result.paymentIntentId !== topup.provider_payment || result.amount !== topup.piastres) {
    throw new Error("XPay refund does not match the original payment");
  }
  const status = String(result.status || "").toLowerCase();
  const failure = String(result.failureCode || result.failureReason || "").toLowerCase();
  return { id: reference(result.id), failed: ["failed", "canceled", "cancelled"].includes(status) &&
    !["refund_outcome_unknown", "unknown"].includes(failure) };
}

function paymob(env, mode) {
  const headers = { authorization: "Token " + env.PAYMOB_SECRET_KEY };
  async function token() {
    const result = await external(paymobBase + "/api/auth/tokens", {
      method: "POST", body: { api_key: env.PAYMOB_API_KEY },
    });
    if (!result.token) throw new Error("Paymob authentication failed");
    return result.token;
  }
  return {
    async create(topup, customer, origin, billing) {
      const label = "Mizan AI Hub prepaid credits";
      const result = await external(paymobBase + "/v1/intention/", {
        method: "POST", headers,
        body: {
          amount: topup.piastres, currency: "EGP", payment_methods: [Number(env.PAYMOB_INTEGRATION_ID)],
          items: [{ name: label, description: label, quantity: 1, amount: topup.piastres }],
          billing_data: { first_name: billing.first_name, last_name: billing.last_name,
            email: customer.email, phone_number: billing.phone, country: "EGY", city: billing.city,
            state: billing.city, street: billing.street, building: billing.building, apartment: "NA", floor: "NA" },
          special_reference: topup.id, expiration: 1800,
          notification_url: origin + "/v1/webhooks/paymob", redirection_url: origin + "/account",
        },
      });
      if (!result.client_secret) throw new Error("Paymob checkout missing");
      const url = new URL("/unifiedcheckout/", paymobBase);
      url.searchParams.set("publicKey", env.PAYMOB_PUBLIC_KEY);
      url.searchParams.set("clientSecret", result.client_secret);
      return { order: reference(result.intention_order_id), url: url.href };
    },
    async verify(request, raw) {
      const tx = webhookJson(raw)?.obj;
      if (!tx || !reference(tx.id) || !reference(tx.order?.id)) throw fail(400, "invalid_webhook", "Invalid Paymob transaction.");
      const fields = paymobFields.map((field) => field.split(".").reduce((node, key) => node?.[key], tx));
      if (fields.some((value) => value !== null && typeof value === "object")) {
        throw fail(400, "invalid_webhook", "Incomplete Paymob transaction signature fields.");
      }
      const canonical = fields.map((value) => value == null ? "" : String(value)).join("");
      signed(new URL(request.url).searchParams.get("hmac"), await mac(env.PAYMOB_HMAC_SECRET, canonical, "SHA-512"));
      return { order: reference(tx.order.id), payment: !tx.has_parent_transaction ? reference(tx.id) : null };
    },
    async lookup(topup, hint) {
      const auth = await token();
      const transactionId = hint?.payment || topup.provider_payment;
      const result = transactionId
        ? await external(paymobBase + "/api/acceptance/transactions/" + encodeURIComponent(transactionId),
          { headers: { authorization: "Bearer " + auth } })
        : await external(paymobBase + "/api/ecommerce/orders/transaction_inquiry", {
          method: "POST", body: { auth_token: auth, order_id: topup.provider_order || "", merchant_order_id: topup.id },
        });
      if (result.is_live !== (mode === "live") || Number(result.integration_id) !== Number(env.PAYMOB_INTEGRATION_ID)) return null;
      if (!topup.provider_order && result.order?.merchant_order_id !== topup.id) return null;
      if (result.is_refund || result.is_void || result.is_auth || result.has_parent_transaction) return null;
      const amount = Number(result.amount_cents);
      const refunded = result.is_voided === true ? amount : Number(result.refunded_amount_cents ?? 0);
      if (result.is_refunded === true && refunded === 0) return null;
      return { order: reference(result.order?.id), payment: reference(result.id), currency: result.currency,
        amount, paidAt: result.paid_at || result.created_at, paid: result.success === true && result.pending === false && result.error_occured === false &&
          (result.is_standalone_payment === true || result.is_captured === true),
        refunded };
    },
    async refund(topup) {
      const result = await external(paymobBase + "/api/acceptance/void_refund/refund", {
        method: "POST", headers,
        body: { transaction_id: topup.provider_payment, amount_cents: String(topup.piastres) },
      });
      return { id: reference(result.id) };
    },
  };
}

export function processor(env, provider) {
  const mode = paymentMode(env);
  if (mode === "fixture" && provider === "fixture" && env.FIXTURE_WEBHOOK_SECRET) {
    return {
      async create(topup, customer, origin) {
        return { order: topup.id, url: origin + "/account?fixture=" + topup.id };
      },
      async verify(request, raw) {
        signed(request.headers.get("x-fixture-signature"), await mac(env.FIXTURE_WEBHOOK_SECRET, raw));
        const data = webhookJson(raw);
        return { order: reference(data.id), event: data };
      },
      async lookup(topup, hint) {
        if (!hint?.event) return null;
        const data = hint.event;
        return { order: hint.order, payment: "fixture-" + topup.id, amount: data.piastres,
          currency: data.currency, paid: data.paid === true, refunded: data.refunded ?? 0 };
      },
      async refund(topup) { return { id: "refund-" + topup.id }; },
    };
  }
  if (!mode || mode === "fixture") return null;
  if (provider === "xpay" && keyMatches(env.XPAY_SECRET_KEY, mode) && env.XPAY_WEBHOOK_SECRET) return xpay(env, mode);
  if (provider === "paymob" && keyMatches(env.PAYMOB_SECRET_KEY, mode) &&
    env.PAYMOB_PUBLIC_KEY?.startsWith(mode === "live" ? "pk_live_" : "pk_test_") &&
    env.PAYMOB_API_KEY && env.PAYMOB_HMAC_SECRET && /^\d+$/.test(env.PAYMOB_INTEGRATION_ID || "")) return paymob(env, mode);
  return null;
}
