import test from "node:test";
import assert from "node:assert/strict";
import { previewRuntime } from "../scripts/preview-runtime.mjs";
import { issueKey } from "../src/lib/keys.js";
import { mac } from "../src/commercial/shared.js";

function client(preview) {
  let cookie = "";
  return async (path, { method = "GET", body, headers = {}, session = true } = {}) => {
    const response = await preview.runtime.dispatchFetch(preview.origin + path, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(method === "GET" ? {} : { origin: preview.origin }),
        ...(session && cookie ? { cookie } : {}), ...headers,
      },
    });
    if (session && response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
    const text = await response.text();
    return { status: response.status, data: response.headers.get("content-type")?.includes("application/json")
      ? JSON.parse(text) : text, headers: response.headers };
  };
}

const post = (call, path, body = {}, headers) => call(path, { method: "POST", body, headers });

async function verification(call, email, fields = {}) {
  const login = await post(call, "/v1/account/login", { locale: "ar", name: "Preview operator", email, ...fields });
  assert.equal(login.status, 202, JSON.stringify(login.data));
  return new URLSearchParams(new URL(login.data.fixture_verification_url).hash.slice(1)).get("verify");
}

test("local Worker preview verifies onboarding, signed top-up, activation, inference, and refund", async (t) => {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  const call = client(preview);
  const other = client(preview);
  const admin = { authorization: "Bearer " + preview.bindings.ADMIN_TOKEN };
  const token = await verification(call, "first@example.test");
  const signIn = await post(call, "/v1/account/verify", { token });
  assert.equal(signIn.status, 200, JSON.stringify(signIn.data));
  assert.match(signIn.headers.get("set-cookie"), /Secure; HttpOnly; SameSite=Lax/);
  assert.equal((await post(other, "/v1/account/verify", { token })).status, 400);
  assert.equal((await other("/v1/account")).status, 401);
  assert.equal((await post(call, "/v1/account/limit", { piastres: 1000 }, { origin: "https://other.example" })).status, 403);

  const unavailable = await call("/v1/account");
  assert.equal(unavailable.data.account.activation, "awaiting_provider");
  const checkoutHeaders = { "idempotency-key": crypto.randomUUID() };
  const requestTopup = (piastres) => post(call, "/v1/account/topups", { provider: "fixture", piastres }, checkoutHeaders);
  assert.equal((await requestTopup(4900)).status, 503);
  assert.equal((await post(call, "/v1/admin/commercial/probe", {}, admin)).data.checks[0].healthy, true);
  assert.equal((await call("/v1/account")).data.account.activation, "awaiting_credits");
  assert.equal((await requestTopup(2499)).status, 400);
  const checkouts = await Promise.all([requestTopup(4900), requestTopup(4900)]);
  const checkout = checkouts[0].data;
  assert.equal(checkout.id, checkouts[1].data.id);
  assert.equal((await requestTopup(14900)).status, 409);
  assert.equal((await call("/v1/account")).data.wallet.balance_micros, 0);

  const event = { id: checkout.id, currency: "EGP", piastres: 4900, paid: true };
  const callback = async (body, invalid = false) => post(call, "/v1/webhooks/fixture", body, {
    "x-fixture-signature": invalid ? "bad" : await mac(preview.bindings.FIXTURE_WEBHOOK_SECRET, JSON.stringify(body)),
  });
  assert.equal((await callback(event, true)).status, 401);
  assert.equal((await callback({ ...event, piastres: 2500 })).status, 200);
  assert.equal((await call("/v1/account")).data.wallet.balance_micros, 0);
  const paid = await Promise.all([callback(event), callback(event), callback(event)]);
  assert.deepEqual(paid.map((result) => result.status), [200, 200, 200]);
  const active = await call("/v1/account");
  assert.equal(active.data.account.activation, "active");
  assert.equal(active.data.wallet.balance_micros, 49_000_000);
  assert.equal(active.data.topups.length, 1);
  assert.equal(active.data.topups[0].state, "paid");

  await post(other, "/v1/account/verify", { token: await verification(other, "second@example.test") });
  assert.equal((await other("/v1/account")).data.wallet.balance_micros, 0);
  const issued = await post(call, "/v1/account/keys", { label: "Preview" });
  assert.equal(issued.status, 201);
  const key = issued.data;
  const authority = { authorization: "Bearer " + key.key };
  assert.equal(key.mode, "test");
  assert.equal(JSON.stringify(await call("/v1/account/keys")).includes(key.key), false);
  assert.equal((await other("/v1/account/keys/" + key.id, { method: "DELETE" })).status, 404);
  assert.equal((await post(call, "/v1/keys", {}, authority)).status, 403);
  assert.equal((await call("/v1/models", { headers: authority })).data.data[0].id, "mizan-fixture");
  const messages = [{ role: "user", content: "Hello" }];
  const chat = await post(call, "/v1/chat/completions", { model: "mizan-fixture", messages }, authority);
  assert.equal(chat.status, 200, JSON.stringify(chat.data));
  assert.equal(chat.data.usage.total_tokens, 16);
  const afterChat = (await call("/v1/account")).data.wallet.balance_micros;
  assert.equal(afterChat, 49_000_000 - 56);
  const failed = await post(call, "/v1/chat/completions", { model: "mizan-fixture", messages, max_tokens: 1 }, authority);
  assert.equal(failed.status, 502);
  const afterFailure = (await call("/v1/account")).data.wallet;
  assert.equal(afterFailure.balance_micros, afterChat);
  assert.equal(afterFailure.reserved_micros, 0);
  assert.equal((await post(call, "/v1/ai/chat/completions", { messages }, authority)).status, 200);

  await post(call, "/v1/account/limit", { piastres: 0 });
  assert.equal((await post(call, "/v1/chat/completions", { messages }, authority)).status, 402);
  await post(call, "/v1/account/limit", { piastres: 49900 });
  await preview.db.prepare("UPDATE credit_wallets SET monthly_limit = 500 WHERE tenant_id = ?").bind(active.data.account.id).run();
  const burst = await Promise.all(Array.from({ length: 10 }, () =>
    post(call, "/v1/chat/completions", { messages, max_tokens: 16 }, authority)));
  assert.ok(burst.some(({ status }) => status === 402));
  assert.ok((await call("/v1/account")).data.wallet.monthly_committed_micros <= 500);
  assert.equal((await call("/v1/account")).data.wallet.reserved_micros, 0);

  assert.equal((await post(call, "/v1/admin/commercial/topups/" + checkout.id + "/refund", {}, admin)).status, 409);
  assert.equal((await callback({ ...event, refunded: 1000 })).status, 200);
  const partial = (await call("/v1/account")).data;
  assert.equal(partial.topups[0].state, "partially_refunded");
  assert.equal(partial.wallet.balance_micros, 39_000_000 - partial.usage[0].charged_micros);
  await callback({ ...event, refunded: 4900 });
  await callback(event); // A late paid callback cannot overwrite the refund.
  assert.equal((await call("/v1/account")).data.topups[0].state, "refunded");
  assert.equal((await post(call, "/v1/account/support", { subject: "Preview", message: "Support check" })).status, 202);
  await post(call, "/v1/account/voice-interest");
  for (let i = 0; i < 3; i++) await post(call, "/v1/admin/commercial/reconcile", {}, admin);
  const synced = (await call("/v1/account")).data;
  assert.match(synced.topups[0].invoice_number, /^FIXTURE-/);
  assert.match(synced.tickets[0].ticket_number, /^FIXTURE-/);
  assert.equal((await call("/v1/admin/commercial/overview", { headers: admin })).data.wallets_with_drift, 0);

  assert.equal((await call("/v1/account/keys/" + key.id, { method: "DELETE" })).status, 200);
  assert.equal((await call("/v1/models", { headers: authority })).status, 401);
  await post(call, "/v1/account/logout");
  assert.equal((await call("/v1/account")).status, 401);
});

test("legacy tenant upgrade requires its key and email, and reuses its tenant identity", async (t) => {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  const call = client(preview);
  const key = await issueKey({ mode: "test", pepper: preview.bindings.API_KEY_PEPPER });
  await preview.db.batch([
    preview.db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES (?, ?, ?, ?)")
      .bind("ten_legacy", "legacy", "Legacy", "legacy@example.test"),
    preview.db.prepare("INSERT INTO api_keys (id, tenant_id, prefix, secret_hash, mode) VALUES (?, ?, ?, ?, ?)")
      .bind("key_" + "1".repeat(24), "ten_legacy", key.prefix, key.secretHash, key.mode),
  ]);
  const wrong = await post(call, "/v1/account/login", { email: "wrong@example.test", legacy_key: key.plaintext });
  assert.equal(wrong.status, 403);
  const token = await verification(call, "legacy@example.test", { legacy_key: key.plaintext });
  assert.equal((await post(call, "/v1/account/verify", { token })).status, 200);
  assert.equal((await call("/v1/account")).data.account.id, "ten_legacy");
  assert.equal((await call("/v1/account/keys")).data.keys.length, 1);
});

test("early-access mode reports unavailable services and captures a bilingual lead", async (t) => {
  const preview = await previewRuntime({ bindings: { ENVIRONMENT: "test", COMMERCIAL_MODE: "early-access" } });
  t.after(() => preview.runtime.dispose());
  const call = client(preview);
  const status = (await call("/v1/status")).data;
  assert.equal(status.inference, "unavailable");
  assert.equal(status.checkout, "unavailable");
  assert.equal((await call("/v1/services/ai-api")).data.sellable, false);
  const lead = { email: "early@example.test", locale: "ar", voice: true };
  await Promise.all([post(call, "/v1/early-access", lead), post(call, "/v1/early-access", lead)]);
  const record = await preview.db.prepare("SELECT COUNT(*) AS total, interest FROM leads WHERE email = ?").bind(lead.email).first();
  assert.equal(record.total, 1);
  assert.equal(record.interest, "hub-early-access-voice");
  const page = await call("/account?lang=ar");
  assert.match(page.data, /lang="ar" dir="rtl"/);
  // Every inline script must parse on its own (the layout emits more than one).
  const scripts = [...page.data.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script));
});

test("funding and a real adapter call gate routing, with no potentially billed fallback", async (t) => {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  const local = client(preview);
  await post(local, "/v1/account/verify", { token: await verification(local, "upstream@example.test") });
  const account = (await local("/v1/account")).data.account;
  const key = (await post(local, "/v1/account/keys", {})).data.key;
  await preview.db.prepare("INSERT INTO credit_ledger (tenant_id, kind, reference, amount) VALUES (?, 'topup', 'funding-test', 25000000)")
    .bind(account.id).run();
  const { default: worker } = await import("../src/index.js");
  let failPrimary = false;
  let failFallback = false;
  const calls = [];
  const env = {
    ...preview.bindings, COMMERCIAL_MODE: "sandbox", INFERENCE_ENABLED: "true", DEFAULT_AI_MODEL: "routed",
    DB: preview.db, AI: { async run(model) {
      calls.push(model);
      if ((model === "primary" && failPrimary) || (model === "fallback" && failFallback)) throw new Error("Upstream error");
      return { response: "OK", usage: { prompt_tokens: 12, completion_tokens: 2 } };
    } },
    MODEL_CATALOG: JSON.stringify([{
      id: "routed", input: 2_000_000, output: 8_000_000, inputLimit: 16000, outputLimit: 512,
      routes: [{ provider: "workers-ai", model: "primary" }, { provider: "workers-ai", model: "fallback" }],
    }]),
  };
  // Use a separate sandbox-mode database for the adapter exercise. Repointing the fixture
  // database at sandbox must be rejected before either inference or payments run.
  const request = (path, opts) => new Request(preview.origin + path, opts);
  assert.equal((await worker.fetch(request("/v1/status"), env, {})).status, 503);
  const sandbox = await previewRuntime({ bindings: { COMMERCIAL_MODE: "sandbox" } });
  t.after(() => sandbox.runtime.dispose());
  env.DB = sandbox.db;
  const { probe, modelStatus } = await import("../src/commercial/inference.js");
  assert.deepEqual((await probe(env)).map(({ healthy }) => healthy), [false, false]);
  assert.deepEqual(calls, []);
  await sandbox.db.prepare("INSERT INTO provider_funding VALUES ('workers-ai', unixepoch() + 300)").run();
  assert.deepEqual((await probe(env)).map(({ healthy }) => healthy), [true, true]);
  assert.equal((await modelStatus(env))[0].available, true);

  const keyRow = await preview.db.prepare("SELECT id, prefix, secret_hash FROM api_keys WHERE tenant_id = ?").bind(account.id).first();
  await sandbox.db.batch([
    sandbox.db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES (?, ?, ?, ?)")
      .bind(account.id, "upstream-tenant", account.name, account.email),
    sandbox.db.prepare("INSERT INTO commercial_accounts VALUES (?, ?, 'en', unixepoch())").bind(account.email, account.id),
    sandbox.db.prepare("INSERT INTO credit_wallets (tenant_id) VALUES (?)").bind(account.id),
    sandbox.db.prepare("INSERT INTO credit_ledger (tenant_id, kind, reference, amount) VALUES (?, 'topup', 'funding-test', 25000000)").bind(account.id),
    sandbox.db.prepare("INSERT INTO api_keys (id, tenant_id, prefix, secret_hash, mode) VALUES (?, ?, ?, ?, 'test')")
      .bind(keyRow.id, account.id, keyRow.prefix, keyRow.secret_hash),
  ]);
  const chat = () => worker.fetch(request("/v1/chat/completions", {
    method: "POST", headers: { authorization: "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({ model: "routed", messages: [{ role: "user", content: "Hello" }] }),
  }), env, {});
  const response = await chat();
  assert.equal(response.status, 200, await response.text());
  assert.equal(calls.at(-1), "primary");
  failPrimary = true;
  const beforeFailure = calls.length;
  assert.equal((await chat()).status, 502);
  assert.deepEqual(calls.slice(beforeFailure), ["primary"]);
  const balance = await sandbox.db.prepare("SELECT balance, reserved FROM credit_wallets WHERE tenant_id = ?").bind(account.id).first();
  assert.equal(balance.balance, 25_000_000 - 40);
  assert.equal(balance.reserved, 0);
  assert.equal((await sandbox.db.prepare("SELECT COUNT(*) AS total FROM usage_events WHERE tenant_id = ?").bind(account.id).first()).total, 1);
  await sandbox.db.prepare("UPDATE provider_funding SET confirmed_until = 0").run();
  assert.equal((await modelStatus(env))[0].available, false);
  assert.equal((await chat()).status, 503);
});

test("commercial mode fails closed for unrecognized values", async () => {
  const { managed } = await import("../src/commercial/routes.js");
  assert.equal(managed({ ENVIRONMENT: "test" }), false);
  assert.equal(managed({ ENVIRONMENT: "test", COMMERCIAL_MODE: "" }), false);
  assert.equal(managed({ ENVIRONMENT: "test", COMMERCIAL_MODE: "typo" }), true);
});

test("malformed model catalogs fail closed", async () => {
  const { modelStatus } = await import("../src/commercial/inference.js");
  const base = { ENVIRONMENT: "test", COMMERCIAL_MODE: "sandbox", INFERENCE_ENABLED: "true" };
  assert.deepEqual(await modelStatus({ ...base, MODEL_CATALOG: "[]" }), []);
  for (const catalog of ["{", "{}", "[null]", '[{"id":"bad"}]',
    '[{"id":"bad","input":1,"output":1,"inputLimit":1,"outputLimit":1,"routes":[null]}]']) {
    await assert.rejects(modelStatus({ ...base, MODEL_CATALOG: catalog }),
      { status: 503, code: "catalog_unavailable" });
  }
});
