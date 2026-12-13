import test from "node:test";
import assert from "node:assert/strict";
import { runFreeCompletion, freeQuotaStatus } from "../src/commercial/free-gateway.js";

const text = { input_modalities: ["text"], output_modalities: ["text"] };
const entries = [
  { id: "free/ok:free", name: "ok", architecture: text, context_length: 8192, pricing: { prompt: "0", completion: "0" } },
  { id: "paid/model", name: "paid", architecture: text, context_length: 8192, pricing: { prompt: "0.000001", completion: "0.000002" } },
];

// Minimal in-memory D1 double for the free_usage statements the gateway issues.
function usageDb() {
  const rows = new Map(); // key tenant|user|day
  const key = (t, u, d) => `${t}|${u}|${d}`;
  return {
    rows,
    prepare(sql) {
      let a = [];
      const self = {
        bind(...args) { a = args; return self; },
        async first() {
          if (sql.includes("INSERT INTO free_usage") && sql.includes("RETURNING")) {
            const [t, u, d, limit] = a;
            const row = rows.get(key(t, u, d)) ?? { requests: 0, input_tokens: 0, output_tokens: 0 };
            if (row.requests >= limit) return null;
            row.requests += 1; rows.set(key(t, u, d), row); return { requests: row.requests };
          }
          if (sql.includes("SUM(requests)")) {
            const [t, d] = a; let total = 0;
            for (const [k, v] of rows) { const [rt, , rd] = k.split("|"); if (rt === t && rd === d) total += v.requests; }
            return { total };
          }
          if (sql.includes("SELECT requests")) { const [t, u, d] = a; return rows.get(key(t, u, d)) ?? null; }
          return null;
        },
        async run() {
          if (sql.includes("UPDATE free_usage SET requests = requests - 1")) {
            const [t, u, d] = a; const row = rows.get(key(t, u, d)); if (row) row.requests -= 1; return { meta: {} };
          }
          if (sql.includes("input_tokens = input_tokens + excluded")) {
            const [t, u, d, i, o] = a; const row = rows.get(key(t, u, d)) ?? { requests: 0, input_tokens: 0, output_tokens: 0 };
            row.input_tokens += i; row.output_tokens += o; rows.set(key(t, u, d), row); return { meta: {} };
          }
          return { meta: {} };
        },
      };
      return self;
    },
  };
}

const okProvider = (captured) => async (url, init) => {
  captured.push({ url, body: JSON.parse(init.body) });
  return Response.json({ choices: [{ message: { content: "hello" } }], usage: { prompt_tokens: 5, completion_tokens: 2 } });
};

const env = { UPSTREAM_API_KEY: "k" };
const body = (model = "free/ok:free") => ({ model, messages: [{ role: "user", content: "hi" }] });

test("a free model is served and the request is pinned with no paid fallback", async () => {
  const captured = [];
  const db = usageDb();
  const result = await runFreeCompletion({ env, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: okProvider(captured), db });
  assert.equal(result.content, "hello");
  assert.equal(captured.length, 1);
  assert.equal(captured[0].body.model, "free/ok:free");
  assert.equal(captured[0].body.provider.allow_fallbacks, false);
  assert.equal("models" in captured[0].body, false); // no fallback array at all
  assert.equal(captured[0].body.provider.data_collection, "deny");
});

test("a non-free model id is refused before any provider call", async () => {
  const captured = [];
  await assert.rejects(runFreeCompletion({ env, tenantId: "t1", userId: "a@x", body: body("paid/model"), entries, fetcher: okProvider(captured), db: usageDb() }),
    (e) => e.code === "model_not_free");
  assert.equal(captured.length, 0);
});

test("unauthenticated callers are refused", async () => {
  await assert.rejects(runFreeCompletion({ env, userId: "", body: body(), entries, fetcher: okProvider([]), db: usageDb() }), (e) => e.status === 401);
  await assert.rejects(runFreeCompletion({ env, tenantId: "", userId: "a", body: body(), entries, fetcher: okProvider([]), db: usageDb() }), (e) => e.status === 401);
});

test("per-user daily quota is enforced and resets on a new day", async () => {
  const db = usageDb();
  const e = { ...env, FREE_USER_DAILY_LIMIT: "2" };
  let day = 1_000;
  const now = () => day;
  for (let i = 0; i < 2; i++) await runFreeCompletion({ env: e, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: okProvider([]), db, now });
  await assert.rejects(runFreeCompletion({ env: e, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: okProvider([]), db, now }),
    (err) => err.code === "free_quota_exhausted");
  day += 86400; // next day
  const ok = await runFreeCompletion({ env: e, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: okProvider([]), db, now });
  assert.equal(ok.content, "hello");
});

test("quota is per tenant: one tenant's usage does not consume another's", async () => {
  const db = usageDb();
  const e = { ...env, FREE_USER_DAILY_LIMIT: "1" };
  await runFreeCompletion({ env: e, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: okProvider([]), db });
  const other = await runFreeCompletion({ env: e, tenantId: "t2", userId: "b@y", body: body(), entries, fetcher: okProvider([]), db });
  assert.equal(other.content, "hello");
});

test("provider outage and rate limit are explained, never silently rerouted", async () => {
  const down = async () => { throw new Error("network"); };
  await assert.rejects(runFreeCompletion({ env, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: down, db: usageDb() }), (e) => e.code === "free_provider_unreachable");
  const limited = async () => new Response("", { status: 429 });
  await assert.rejects(runFreeCompletion({ env, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: limited, db: usageDb() }), (e) => e.code === "free_rate_limited");
});

test("a missing upstream key fails closed", async () => {
  await assert.rejects(runFreeCompletion({ env: {}, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: okProvider([]), db: usageDb() }), (e) => e.code === "free_unavailable");
});

test("quota status reports remaining without consuming", async () => {
  const db = usageDb();
  await runFreeCompletion({ env: { ...env, FREE_USER_DAILY_LIMIT: "5" }, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: okProvider([]), db });
  const status = await freeQuotaStatus(db, { tenantId: "t1", userId: "a@x", env: { FREE_USER_DAILY_LIMIT: "5" } });
  assert.equal(status.user_remaining, 4);
  assert.ok(status.resets_at);
});

test("a served free request never mutates a paid balance, wallet or settlement table", async () => {
  const touched = [];
  const base = usageDb();
  const trackingDb = {
    prepare(sql) {
      touched.push(sql);
      return base.prepare(sql);
    },
  };
  const result = await runFreeCompletion({ env, tenantId: "t1", userId: "a@x", body: body(), entries, fetcher: okProvider([]), db: trackingDb });
  assert.equal(result.content, "hello");
  // Every statement in a free call is confined to the dedicated free_usage table.
  assert.ok(touched.length > 0);
  assert.ok(touched.every((sql) => /free_usage/.test(sql)), "free path touched a non-free table: " + touched.join(" | "));
  assert.ok(!touched.some((sql) => /(credit_wallet|wallet|piastres|inference_reservations|usage_events|credit_topups)/.test(sql)));
});
