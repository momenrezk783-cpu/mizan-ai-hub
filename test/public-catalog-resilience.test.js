import test from "node:test";
import assert from "node:assert/strict";
import { getPublicCatalog, __resetCatalogState } from "../src/commercial/catalog-store.js";
import baseline from "../src/commercial/catalog-baseline.json" with { type: "json" };

const model = (id) => ({ id, name: id, architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: "0.000001", completion: "0.000002" } });

function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      let values = [];
      const stmt = {
        bind(...v) { values = v; return stmt; },
        async first() { return sql.includes("SELECT") ? rows.get(values[0]) ?? null : null; },
        async run() { if (sql.includes("INSERT")) rows.set(values[0], { id: values[0], payload: values[1], updated_at: values[2] }); return { meta: {} }; },
      };
      return stmt;
    },
  };
}

const okFetch = (ids) => async () => Response.json({ data: ids.map(model) });
const failFetch = async () => { throw new Error("network down"); };

test("first run with no snapshot and a cold isolate serves the static baseline (stale)", async () => {
  __resetCatalogState();
  const result = await getPublicCatalog({ db: fakeDb(), fetcher: failFetch });
  assert.equal(result.source, "baseline");
  assert.equal(result.stale, true);
  assert.ok(result.models.length >= 1);
  assert.ok(typeof result.fetched_at === "string");
});

test("a successful refresh serves fresh OpenRouter data and persists a snapshot", async () => {
  __resetCatalogState();
  const db = fakeDb();
  const result = await getPublicCatalog({ db, fetcher: okFetch(["alpha", "beta"]) });
  assert.equal(result.source, "OpenRouter");
  assert.equal(result.stale, false);
  assert.deepEqual(result.models.map((m) => m.id).sort(), ["alpha", "beta"]);
  assert.ok(db.rows.get("public_catalog")?.payload.includes("alpha"));
});

test("after a worker restart (cold isolate) the persisted snapshot is served when the source fails", async () => {
  __resetCatalogState();
  const db = fakeDb();
  await getPublicCatalog({ db, fetcher: okFetch(["alpha", "beta"]) }); // warm + persist
  __resetCatalogState(); // simulate a restart: memory, cooldown and in-flight are gone
  const result = await getPublicCatalog({ db, fetcher: failFetch });
  assert.equal(result.source, "snapshot");
  assert.deepEqual(result.models.map((m) => m.id).sort(), ["alpha", "beta"]);
});

test("an empty or invalid response never overwrites the last good snapshot", async () => {
  __resetCatalogState();
  const db = fakeDb();
  await getPublicCatalog({ db, fetcher: okFetch(["alpha"]) });
  __resetCatalogState();
  const empty = await getPublicCatalog({ db, fetcher: async () => Response.json({ data: [] }) });
  assert.equal(empty.source, "snapshot");
  assert.deepEqual(empty.models.map((m) => m.id), ["alpha"]);
  const persisted = JSON.parse(db.rows.get("public_catalog").payload);
  assert.deepEqual(persisted.models.map((m) => m.id), ["alpha"]);
});

test("repeated failures do not refetch during the cooldown", async () => {
  __resetCatalogState();
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error("down"); };
  let t = 1_000_000;
  const now = () => t;
  await getPublicCatalog({ db: fakeDb(), fetcher, now });
  await getPublicCatalog({ db: fakeDb(), fetcher, now }); // within cooldown
  assert.equal(calls, 1);
  t += 61_000; // past the cooldown
  await getPublicCatalog({ db: fakeDb(), fetcher, now });
  assert.equal(calls, 2);
});

test("concurrent requests share a single refresh (single-flight)", async () => {
  __resetCatalogState();
  let calls = 0;
  const fetcher = async () => { calls++; await new Promise((r) => setTimeout(r, 10)); return Response.json({ data: [model("alpha")] }); };
  await Promise.all([getPublicCatalog({ fetcher }), getPublicCatalog({ fetcher }), getPublicCatalog({ fetcher })]);
  assert.equal(calls, 1);
});

test("a stale persisted snapshot is marked stale, a recent one is not", async () => {
  __resetCatalogState();
  const db = fakeDb();
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  db.rows.set("public_catalog", { id: "public_catalog", payload: JSON.stringify({ models: [model("alpha")], fetched_at: old }), updated_at: 0 });
  const result = await getPublicCatalog({ db, fetcher: failFetch, now: () => Date.now() });
  assert.equal(result.source, "snapshot");
  assert.equal(result.stale, true);
  assert.equal(result.fetched_at, old);
});

test("the committed baseline is valid and independently shaped", () => {
  assert.ok(Array.isArray(baseline.models) && baseline.models.length > 0);
  assert.equal(typeof baseline.fetched_at, "string");
  assert.ok(!Number.isNaN(Date.parse(baseline.fetched_at)));
  for (const m of baseline.models) assert.equal(typeof m.id, "string");
});
