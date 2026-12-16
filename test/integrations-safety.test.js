import test from "node:test";
import assert from "node:assert/strict";
import {
  createIdempotencyStore,
  executeWithSafety,
  isTransientError,
  requestFingerprint,
  safeProviderError,
  withRetry,
} from "../src/integrations/safety.js";

test("reads retry transient failures with bounded exponential backoff", async () => {
  let attempts = 0;
  const delays = [];
  const result = await withRetry(async () => {
    attempts++;
    if (attempts < 3) throw Object.assign(new Error("temporarily unavailable"), { status: 503 });
    return "ok";
  }, { attempts: 3, baseDelayMs: 100, sleep: async (ms) => delays.push(ms) });
  assert.equal(result, "ok");
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [100, 200]);
});

test("retry attempts are capped and non-transient errors are not retried", async () => {
  let transient = 0;
  await assert.rejects(withRetry(async () => {
    transient++;
    throw Object.assign(new Error("still down"), { status: 503 });
  }, { attempts: 50, baseDelayMs: 1, sleep: async () => {} }), { status: 503 });
  assert.equal(transient, 5);

  let permanent = 0;
  await assert.rejects(withRetry(async () => {
    permanent++;
    throw Object.assign(new Error("bad request"), { status: 400 });
  }, { attempts: 3, sleep: async () => {} }), { status: 400 });
  assert.equal(permanent, 1);
  assert.equal(isTransientError({ status: 429 }), true);
  assert.equal(isTransientError({ status: 400 }), false);
});

test("writes never auto-retry and require an idempotency key", async () => {
  let missingKeyCalls = 0;
  await assert.rejects(executeWithSafety({
    effect: "write",
    run: async () => { missingKeyCalls++; return {}; },
  }), { code: "idempotency_key_required" });
  assert.equal(missingKeyCalls, 0);

  for (const effect of ["write", "financial", "outbound_communication"]) {
    let calls = 0;
    await assert.rejects(executeWithSafety({
      effect,
      key: "idem-" + effect,
      run: async () => {
        calls++;
        throw Object.assign(new Error("x-api-key: sk_live_never_return_me"), { status: 503, code: "provider_error" });
      },
    }), (error) => {
      assert.equal(error.code, "provider_error");
      assert.equal(error.status, 503);
      assert.doesNotMatch(error.message, /never_return_me|sk_live/);
      return true;
    });
    assert.equal(calls, 1, effect + " must not auto-retry");
  }
});

test("reads use retry while delete is refused", async () => {
  let reads = 0;
  const result = await executeWithSafety({
    effect: "read",
    run: async () => {
      reads++;
      if (reads === 1) throw Object.assign(new Error("timeout"), { status: 504 });
      return { ok: true };
    },
    retry: { attempts: 2, baseDelayMs: 1, sleep: async () => {} },
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(reads, 2);

  let deletes = 0;
  await assert.rejects(executeWithSafety({
    effect: "delete",
    key: "delete-key",
    run: async () => { deletes++; },
  }), { code: "delete_disabled", status: 403 });
  assert.equal(deletes, 0);
});

test("idempotency store deduplicates concurrent and repeated writes", async () => {
  const store = createIdempotencyStore();
  const key = await requestFingerprint({
    tenantId: "tenant_a",
    appId: "zohocrm",
    toolSlug: "ZOHO_CREATE_CONTACT",
    arguments: { last_name: "Example", email: "example@example.invalid" },
  });
  let calls = 0;
  const run = async () => {
    calls++;
    await Promise.resolve();
    return { created: true };
  };
  const [first, second] = await Promise.all([
    executeWithSafety({ effect: "write", key, store, run }),
    executeWithSafety({ effect: "write", key, store, run }),
  ]);
  assert.equal(calls, 1);
  assert.deepEqual(first, { created: true });
  assert.deepEqual(second, { created: true });
  const third = await executeWithSafety({ effect: "write", key, store, run });
  assert.equal(calls, 1);
  assert.deepEqual(third, { created: true });
});

test("a failed write outcome is cached instead of mutating twice", async () => {
  let now = 1000;
  const store = createIdempotencyStore({ ttlMs: 60_000, now: () => now });
  let calls = 0;
  const run = async () => {
    calls++;
    throw Object.assign(new Error("network reset after send"), { status: 502, code: "provider_error" });
  };
  await assert.rejects(executeWithSafety({ effect: "write", key: "same-key", store, run }), { code: "provider_error" });
  await assert.rejects(executeWithSafety({ effect: "write", key: "same-key", store, run }), { code: "provider_error" });
  assert.equal(calls, 1);
  now += 60_001;
  await assert.rejects(executeWithSafety({ effect: "write", key: "same-key", store, run }), { code: "provider_error" });
  assert.equal(calls, 2, "expired outcomes may be reconciled again");
});

test("request fingerprints are stable, domain-separated and SHA-256", async () => {
  const a = await requestFingerprint({
    tenantId: "tenant_a", appId: "zohocrm", toolSlug: "ZOHO_CREATE_CONTACT",
    arguments: { b: 2, a: 1 },
  });
  const b = await requestFingerprint({
    tenantId: "tenant_a", appId: "zohocrm", toolSlug: "ZOHO_CREATE_CONTACT",
    arguments: { a: 1, b: 2 },
  });
  const otherTenant = await requestFingerprint({
    tenantId: "tenant_b", appId: "zohocrm", toolSlug: "ZOHO_CREATE_CONTACT",
    arguments: { a: 1, b: 2 },
  });
  const otherArgs = await requestFingerprint({
    tenantId: "tenant_a", appId: "zohocrm", toolSlug: "ZOHO_CREATE_CONTACT",
    arguments: { a: 1, b: 3 },
  });
  assert.match(a, /^sha256:[a-f0-9]{64}$/);
  assert.equal(a, b);
  assert.notEqual(a, otherTenant);
  assert.notEqual(a, otherArgs);
});

test("sanitized provider errors preserve only safe metadata", () => {
  const safe = safeProviderError({
    status: 502,
    code: "provider_error",
    message: "x-api-key: sk_live_never_return_me",
  });
  assert.equal(safe.code, "provider_error");
  assert.equal(safe.status, 502);
  assert.equal(safe.message, "provider_error");
  assert.doesNotMatch(JSON.stringify({ message: safe.message, code: safe.code }), /never_return_me|sk_live/);
});
