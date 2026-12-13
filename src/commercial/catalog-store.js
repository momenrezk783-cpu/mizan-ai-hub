// Hybrid, resilient public model catalog.
//
// The catalog is public pricing metadata for display only; it never authorizes inference or
// settles credits. It is served from three layers, cheapest first:
//
//   1. Isolate memory cache  - per-worker-instance, purely a speed layer, never authoritative.
//   2. Last good snapshot    - persisted in the existing D1 database (no new paid service),
//                              so a Worker restart does not lose it.
//   3. Static baseline       - a committed snapshot in the repo, so the system works from the
//                              very first request even with nothing warm.
//
// OpenRouter is only the refresh source. A failure there never turns into a 503 as long as a
// snapshot or the baseline exists. A refresh is single-flight (concurrent callers share one
// request) and rate limited by a cooldown, so a down provider is not hammered. An empty,
// incomplete or invalid response never overwrites the last good snapshot.

import baseline from "./catalog-baseline.json" with { type: "json" };
import { catalogQuotes, pricingPolicy } from "./public-catalog.js";

const SOURCE_URL = "https://openrouter.ai/api/v1/models";
const ROW_ID = "public_catalog";
const ENTRIES_ROW = "public_catalog_entries";
const MEMORY_TTL_MS = 5 * 60 * 1000;   // how long a fresh result is reused without refetching
const COOLDOWN_MS = 60 * 1000;         // minimum gap between refresh attempts after a failure
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // older persisted snapshots are still served, but marked stale

// Isolate-local memory: { payload, fetchedAt } for the last fresh OpenRouter result.
let memory = null;
let lastAttemptAt = 0;
let inFlight = null;

function shape(models, { fetchedAt, source, stale }) {
  return Object.freeze({
    currency: "EGP", unit: "million_text_tokens", policy: pricingPolicy, quote_only: true,
    source, fetched_at: fetchedAt, stale, models,
  });
}

function validBaseline() {
  const models = Array.isArray(baseline?.models) ? baseline.models : [];
  return models.length > 0;
}

function isComplete(data) {
  // OpenRouter's payload is { data: [...] }; reject anything that is not a non-empty model list.
  return Array.isArray(data?.data) && data.data.length > 0;
}

async function fetchFresh(fetcher) {
  const response = await fetcher(SOURCE_URL, {
    headers: { accept: "application/json" }, redirect: "error",
    signal: AbortSignal.timeout(8000), cf: { cacheEverything: true, cacheTtl: 300 },
  });
  if (!response.ok) throw new Error("catalog_source_unavailable");
  const body = await response.json();
  if (!isComplete(body)) throw new Error("catalog_source_incomplete");
  const models = catalogQuotes(body.data);
  if (!models.length) throw new Error("catalog_source_invalid");
  return Object.freeze({ models, entries: body.data, fetchedAt: new Date().toISOString() });
}

// The raw upstream entries (id, pricing, architecture) for the current catalog, from the same
// layers as the quoted catalog. Free eligibility is decided from these, never from quotes.
let entryMemory = null;
let entryAttemptAt = 0;

export async function getCatalogEntries({ db = null, fetcher = fetch, now = Date.now } = {}) {
  if (entryMemory && now() - entryMemory.at < MEMORY_TTL_MS) return entryMemory.entries;
  if (now() - entryAttemptAt >= COOLDOWN_MS) {
    entryAttemptAt = now();
    try {
      const response = await fetcher(SOURCE_URL, {
        headers: { accept: "application/json" }, redirect: "error",
        signal: AbortSignal.timeout(8000), cf: { cacheEverything: true, cacheTtl: 300 },
      });
      if (response.ok) {
        const body = await response.json();
        if (isComplete(body)) {
          const entries = Object.freeze(body.data);
          entryMemory = { entries, at: now() };
          await writeEntries(db, entries);
          return entries;
        }
      }
    } catch { /* fall through */ }
  }
  const persisted = await readEntries(db);
  return persisted ?? Object.freeze([]);
}

async function readEntries(db) {
  if (!db) return null;
  try {
    const row = await db.prepare("SELECT payload FROM catalog_snapshots WHERE id = ?").bind(ENTRIES_ROW).first();
    const parsed = row?.payload ? JSON.parse(row.payload) : null;
    return Array.isArray(parsed?.entries) && parsed.entries.length ? Object.freeze(parsed.entries) : null;
  } catch { return null; }
}

async function writeEntries(db, entries) {
  if (!db) return;
  try {
    await db.prepare("INSERT INTO catalog_snapshots (id, payload, updated_at) VALUES (?, ?, ?) \
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at")
      .bind(ENTRIES_ROW, JSON.stringify({ entries }), Math.floor(Date.now() / 1000)).run();
  } catch { /* best effort */ }
}

async function readSnapshot(db) {
  if (!db) return null;
  try {
    const row = await db.prepare("SELECT payload FROM catalog_snapshots WHERE id = ?").bind(ROW_ID).first();
    if (!row?.payload) return null;
    const parsed = JSON.parse(row.payload);
    return Array.isArray(parsed.models) && parsed.models.length > 0 ? parsed : null;
  } catch { return null; }
}

async function writeSnapshot(db, models, fetchedAt) {
  if (!db) return;
  try {
    const payload = JSON.stringify({ models, fetched_at: fetchedAt });
    await db.prepare("INSERT INTO catalog_snapshots (id, payload, updated_at) VALUES (?, ?, ?) \
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at")
      .bind(ROW_ID, payload, Math.floor(Date.now() / 1000)).run();
  } catch { /* persistence is best effort; serving must never fail because of it */ }
}

/**
 * Returns the catalog, never failing while a snapshot or the baseline exists.
 * `db` is the existing D1 binding; `fetcher` is injectable for tests.
 */
export async function getPublicCatalog({ db = null, fetcher = fetch, now = Date.now } = {}) {
  // 1. fresh memory result
  if (memory && now() - memory.at < MEMORY_TTL_MS) {
    return shape(memory.models, { fetchedAt: memory.fetchedAt, source: "OpenRouter", stale: false });
  }

  const mayRefresh = now() - lastAttemptAt >= COOLDOWN_MS;
  if (mayRefresh) {
    if (!inFlight) {
      lastAttemptAt = now();
      inFlight = (async () => {
        const fresh = await fetchFresh(fetcher);
        memory = { models: fresh.models, fetchedAt: fresh.fetchedAt, at: now() };
        await writeSnapshot(db, fresh.models, fresh.fetchedAt);
        return fresh;
      })().finally(() => { inFlight = null; });
    }
    try {
      const fresh = await inFlight;
      return shape(fresh.models, { fetchedAt: fresh.fetchedAt, source: "OpenRouter", stale: false });
    } catch { /* fall through to persisted / baseline */ }
  }

  // 2. last good persisted snapshot
  const snapshot = await readSnapshot(db);
  if (snapshot) {
    const age = now() - Date.parse(snapshot.fetched_at);
    return shape(snapshot.models, { fetchedAt: snapshot.fetched_at, source: "snapshot", stale: !(age < SNAPSHOT_MAX_AGE_MS) });
  }

  // 3. static baseline
  if (validBaseline()) {
    return shape(baseline.models, { fetchedAt: baseline.fetched_at, source: "baseline", stale: true });
  }

  // Only reachable if the committed baseline were empty - a build defect, not a provider outage.
  throw new Error("catalog_unavailable");
}

// Test hook: reset the isolate-local state between cases.
export function __resetCatalogState() { memory = null; lastAttemptAt = 0; inFlight = null; entryMemory = null; entryAttemptAt = 0; }
