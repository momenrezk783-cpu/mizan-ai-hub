import test from "node:test";
import assert from "node:assert/strict";
import { previewRuntime } from "../scripts/preview-runtime.mjs";
import { validateJsonSchema } from "../src/commercial/discovery/source.js";
import { classifyProvider, createFreeInferenceSource } from "../src/commercial/discovery/free-inference.js";
import { syncSource } from "../src/commercial/discovery/sync.js";
import { runFreeSync } from "../src/commercial/discovery/run.js";

// ---- deterministic upstream fixture ----------------------------------------------------

const schema = { type: "object", required: ["providers"], properties: { providers: { type: "array", items: {
  type: "object", required: ["name", "url", "free_type", "verified", "models"], properties: {
    name: { type: "string" }, url: { type: "string" }, free_type: { type: "string", enum: ["Rate-limited free", "Trial credits", "Promo free (limited time)"] },
    verified: { type: "string" }, access_method: { type: "string", enum: ["api_key", "login", "bundled"] },
    channel: { type: "string", enum: ["api", "feed", "web"] }, card_required: { type: "boolean" },
    models: { type: "array", items: { type: "object", required: ["name", "cost", "context", "rpm", "tpm", "rpd", "tpd", "verified"], properties: {
      name: { type: "string" }, cost: { type: "string" }, context: { type: "string" }, rpm: { type: "string" },
      tpm: { type: "string" }, rpd: { type: "string" }, tpd: { type: "string" }, verified: { type: "string" },
      context_tokens: { type: "integer" }, modality: { type: "string" } } } } } } } } };

const model = (name) => ({ name, cost: "$0", context: "8K", context_tokens: 8192, modality: "text", rpm: "10", tpm: "Not published", rpd: "50", tpd: "10000", verified: "2026-12-01" });
const provider = (name, extra = {}) => ({ name, url: `https://${name.toLowerCase()}.example`, free_type: "Rate-limited free", access_method: "api_key", channel: "api", verified: "2026-12-01", verified_method: "docs", models: [model("m-1")], ...extra });
const catalog = (providers) => ({ title: "fixture", verified: "2026-12-01", website: "https://fixture.example", columns: [], data_version: "v" + providers.length, providers });

function source(providers, { fail = false, invalid = false } = {}) {
  const base = createFreeInferenceSource({ fetcher: async (url) => {
    if (fail) throw new Error("network down");
    if (url.endsWith("schema.json")) return Response.json(schema);
    if (invalid) return Response.json({ providers: [{ name: 42 }] });
    return Response.json(catalog(providers));
  } });
  return base;
}

async function freshDb(t) {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  return preview.db;
}

async function freshPreview(t) {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  return preview;
}

// ---- schema validation -----------------------------------------------------------------

test("schema validation rejects malformed upstream data", () => {
  assert.deepEqual(validateJsonSchema(schema, catalog([provider("A")])), []);
  const errors = validateJsonSchema(schema, { providers: [{ name: 42 }] });
  assert.ok(errors.some((e) => e.includes("$.providers[0].name")));
  assert.ok(errors.some((e) => e.includes("$.providers[0].free_type is required")));
});

// ---- classification: two independent dimensions ------------------------------------------

test("free access type and connection method are classified independently", () => {
  const apiKey = classifyProvider({ free_type: "Rate-limited free", access_method: "api_key", channel: "api" });
  assert.deepEqual([apiKey.freeAccessType, apiKey.connectionMethod], ["free_api", "own_api_key"]);
  const login = classifyProvider({ free_type: "Rate-limited free", access_method: "login", channel: "api" });
  assert.deepEqual([login.freeAccessType, login.connectionMethod], ["free_api", "oauth"]);
  const web = classifyProvider({ free_type: "Rate-limited free", access_method: "bundled", channel: "web" });
  assert.deepEqual([web.freeAccessType, web.connectionMethod], ["free_website_only", "external_only"]);
  const trial = classifyProvider({ free_type: "Trial credits", access_method: "api_key", channel: "api" });
  assert.deepEqual([trial.freeAccessType, trial.connectionMethod], ["trial_credits", "own_api_key"]);
  const promo = classifyProvider({ free_type: "Promo free (limited time)", access_method: "api_key", channel: "api" });
  assert.equal(promo.freeAccessType, "promo");
});

test("an unknown upstream free type stays unclassified instead of being guessed", () => {
  const result = classifyProvider({ free_type: "Something new", access_method: "api_key", channel: "api" });
  assert.equal(result.freeAccessType, null);
  assert.ok(result.reasons.includes("unknown_free_type"));
});

// ---- sync: import, incremental change, fail-safe, non-destructive ------------------------

test("a first sync imports providers and models as claims, not as verified facts", async (t) => {
  const db = await freshDb(t);
  const summary = await syncSource(db, source([provider("Alpha"), provider("Beta")]));
  assert.equal(summary.added, 2);
  const rows = await db.prepare("SELECT name, verification, mizan_enabled, mizan_approved FROM free_providers ORDER BY name").all();
  assert.deepEqual(rows.results.map((r) => [r.name, r.verification, r.mizan_enabled, r.mizan_approved]),
    [["Alpha", "imported", 0, 0], ["Beta", "imported", 0, 0]]);
  const models = await db.prepare("SELECT COUNT(*) AS n FROM free_provider_models").first();
  assert.equal(models.n, 2);
});

test("an incremental sync detects changes and preserves operator decisions", async (t) => {
  const db = await freshDb(t);
  await syncSource(db, source([provider("Alpha")]));
  const id = (await db.prepare("SELECT id FROM free_providers").first()).id;
  await db.prepare("UPDATE free_providers SET mizan_enabled = 1, mizan_approved = 1, verification = 'validated' WHERE id = ?").bind(id).run();
  // Alpha's upstream notes change; the operator decision must survive.
  const summary = await syncSource(db, source([provider("Alpha", { notes: "changed upstream" })]));
  assert.equal(summary.changed, 1);
  const row = await db.prepare("SELECT mizan_enabled, mizan_approved, verification, notes FROM free_providers WHERE id = ?").bind(id).first();
  assert.deepEqual([row.mizan_enabled, row.mizan_approved, row.verification], [1, 1, "validated"]);
  assert.equal(row.notes, "changed upstream");
});

test("a failed or invalid fetch never overwrites the last known-good catalog", async (t) => {
  const db = await freshDb(t);
  await syncSource(db, source([provider("Alpha")]));
  await assert.rejects(syncSource(db, source([provider("Empty")], { fail: true })), /network down/);
  await assert.rejects(syncSource(db, source([], { invalid: true })), /source_invalid/);
  const rows = await db.prepare("SELECT name FROM free_providers").all();
  assert.deepEqual(rows.results.map((r) => r.name), ["Alpha"]);
  const health = await db.prepare("SELECT health, last_error FROM free_provider_sources").first();
  assert.equal(health.health, "degraded");
  assert.equal(health.last_error, "source_invalid");
});

test("an upstream removal keeps history, marks the provider unavailable and disables it", async (t) => {
  const db = await freshDb(t);
  await syncSource(db, source([provider("Alpha"), provider("Beta")]));
  const id = (await db.prepare("SELECT id FROM free_providers WHERE name = 'Beta'").first()).id;
  await db.prepare("UPDATE free_providers SET mizan_enabled = 1 WHERE id = ?").bind(id).run();
  const summary = await syncSource(db, source([provider("Alpha")]));
  assert.equal(summary.removed, 1);
  const row = await db.prepare("SELECT upstream_status, mizan_enabled FROM free_providers WHERE id = ?").bind(id).first();
  assert.deepEqual([row.upstream_status, row.mizan_enabled], ["removed_upstream", 0]);
  const history = await db.prepare("SELECT event FROM free_provider_history WHERE provider_id = ? ORDER BY created_at").bind(id).all();
  assert.ok(history.results.some((h) => h.event === "removed_upstream"));
});

// ---- customer/admin visibility ----------------------------------------------------------

test("only validated, approved and enabled providers are customer visible; pending stays admin-only", async (t) => {
  const db = await freshDb(t);
  await syncSource(db, source([
    provider("ApiFree", { access_method: "api_key", channel: "api" }),
    provider("WebOnly", { access_method: "bundled", channel: "web" }),
    provider("Pending"),
  ]));
  const { publicFreeProviders, adminFreeSources, decideFreeProvider } = await import("../src/commercial/discovery/admin.js");
  let publicView = await publicFreeProviders(db);
  assert.deepEqual(publicView.groups.free_api, []); // imported but not yet approved
  const ids = await db.prepare("SELECT id, name FROM free_providers").all();
  for (const row of ids.results) {
    await decideFreeProvider(db, row.id, { action: "approve" });
    if (row.name !== "Pending") await decideFreeProvider(db, row.id, { action: "enable" });
  }
  publicView = await publicFreeProviders(db);
  assert.deepEqual(publicView.groups.free_api.map((p) => p.name), ["ApiFree"]);
  assert.deepEqual(publicView.groups.free_website_only.map((p) => p.name), ["WebOnly"]);
  const admin = await adminFreeSources(db);
  assert.equal(admin.summary.total, 3);
  // Pending was approved but not enabled -> not public.
  assert.ok(!Object.values(publicView.groups).flat().some((p) => p.name === "Pending"));
});

test("the public provider catalog is tenant-independent (no tenant input) and exposes no secrets", async (t) => {
  const db = await freshDb(t);
  await syncSource(db, source([provider("Alpha")]));
  const { publicFreeProviders } = await import("../src/commercial/discovery/admin.js");
  const view = await publicFreeProviders(db);
  const serialized = JSON.stringify(view);
  assert.ok(!serialized.includes("UPSTREAM"));
  assert.ok(!serialized.includes("api_key="));
  assert.equal(typeof view.groups, "object");
});

// ---- scheduled execution ---------------------------------------------------------------

test("the scheduled runner is bounded and isolates a failing source", async () => {
  const db = { batch: async () => [], prepare: () => ({ bind: () => ({ run: async () => ({}), first: async () => null, all: async () => ({ results: [] }) }) }) };
  const results = await runFreeSync(db, { sources: [source([provider("Alpha")], { fail: true })], timeoutMs: 1000 });
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, false);
  // A raw provider message is never echoed; it is normalized to a bounded code.
  assert.equal(results[0].error, "source_error");
});

// ---- HTTP surface ----------------------------------------------------------------------

test("admin discovery endpoints require the operator token", async (t) => {
  const preview = await freshPreview(t);
  const url = preview.origin + "/v1/admin/free-sources";
  const anonymous = await preview.runtime.dispatchFetch(url, { headers: {} });
  assert.notEqual(anonymous.status, 200);
  const authorized = await preview.runtime.dispatchFetch(url, { headers: { authorization: "Bearer " + preview.bindings.ADMIN_TOKEN } });
  assert.equal(authorized.status, 200);
  const body = await authorized.json();
  assert.ok(Array.isArray(body.sources) && body.summary);
});

test("the public provider catalog is reachable without authentication", async (t) => {
  const preview = await freshPreview(t);
  const response = await preview.runtime.dispatchFetch(preview.origin + "/v1/free/providers", { headers: {} });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.groups.free_api && body.groups.free_website_only);
  assert.match(body.note, /Mizan does not provide inference/);
});
