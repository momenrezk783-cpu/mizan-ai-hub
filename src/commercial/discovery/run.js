// Bounded synchronization runner: one adapter at a time, each isolated so one failing
// source cannot stop the others and never corrupts the stored catalog.

import { createFreeInferenceSource } from "./free-inference.js";
import { syncSource } from "./sync.js";

/** The adapters enabled in this deployment. More sources are added here, not in sync logic. */
export function activeSources({ fetcher = fetch } = {}) {
  return [createFreeInferenceSource({ fetcher })];
}

/**
 * Runs every active source with a per-source timeout. Returns per-source results; a failed
 * source reports its error and leaves stored data untouched.
 */
export async function runFreeSync(db, { sources = activeSources(), timeoutMs = 30_000 } = {}) {
  const results = [];
  for (const source of sources) {
    try {
      const summary = await withTimeout(syncSource(db, source), timeoutMs);
      results.push({ source: source.id, ok: true, ...summary });
    } catch (error) {
      results.push({ source: source.id, ok: false, error: /^[a-z_]+$/.test(error?.message ?? "") ? error.message : "source_error" });
    }
  }
  return Object.freeze(results);
}

function withTimeout(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("source_timeout")), timeoutMs); }),
  ]);
}
