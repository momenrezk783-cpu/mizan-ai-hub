import test from "node:test";
import assert from "node:assert/strict";
import { getPublicCatalog, getCatalogEntries, __resetCatalogState } from "../src/commercial/catalog-store.js";

// After merging PR #27 into main the catalog store serves two shapes from one hybrid stack:
// the quoted catalog (getPublicCatalog) and the raw upstream entries used for free eligibility
// (getCatalogEntries). Both must keep the memory/snapshot/baseline behaviour and must not
// overwrite each other's persisted rows.

const entry = (id, prompt = "0.000001") => ({
  id, name: id, context_length: 8192,
  architecture: { input_modalities: ["text"], output_modalities: ["text"] },
  pricing: { prompt, completion: prompt },
});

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

const okFetch = (ids) => async () => Response.json({ data: ids.map((id) => entry(id)) });
const failFetch = async () => { throw new Error("network down"); };

test("quoted catalog and raw entries are served independently from one store", async () => {
  __resetCatalogState();
  const db = fakeDb();
  const quoted = await getPublicCatalog({ db, fetcher: okFetch(["a/one", "b/two"]) });
  assert.equal(quoted.source, "OpenRouter");
  assert.deepEqual(quoted.models.map((m) => m.id).sort(), ["a/one", "b/two"]);
  // The raw-entry view persists under its own row id and returns the unquoted entries.
  const entries = await getCatalogEntries({ db, fetcher: okFetch(["a/one", "b/two"]) });
  assert.deepEqual(entries.map((e) => e.id).sort(), ["a/one", "b/two"]);
  // Both row ids coexist in the snapshot table - neither clobbered the other.
  assert.ok(db.rows.has("public_catalog"));
  assert.ok(db.rows.has("public_catalog_entries"));
});

test("raw entries fall back to the persisted snapshot when the source fails", async () => {
  __resetCatalogState();
  const db = fakeDb();
  await getCatalogEntries({ db, fetcher: okFetch(["a/one"]) });
  __resetCatalogState(); // simulate a cold isolate / worker restart
  const entries = await getCatalogEntries({ db, fetcher: failFetch });
  assert.deepEqual(entries.map((e) => e.id), ["a/one"]);
});

test("raw entries return an empty list, never throw, when nothing is available", async () => {
  __resetCatalogState();
  const entries = await getCatalogEntries({ db: fakeDb(), fetcher: failFetch });
  assert.deepEqual(entries, []);
});

test("quoted catalog still serves the baseline while raw entries are unavailable", async () => {
  __resetCatalogState();
  const quoted = await getPublicCatalog({ db: fakeDb(), fetcher: failFetch });
  assert.equal(quoted.source, "baseline");
  assert.ok(quoted.models.length >= 1);
});
