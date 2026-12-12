// Runs one Website Intelligence scan end to end.
//
// scan -> readiness -> artifacts -> persist -> evidence. The result is stored and returned;
// nothing is written to the scanned site. Any failure is recorded as a failed scan with a
// sanitized reason, so the UI can show what happened without leaking internals.

import { scanSite } from "./scanner.js";
import { assessReadiness } from "./readiness.js";
import { generateArtifacts } from "./artifacts.js";
import { createSafeFetcher, assertSafeTarget } from "./safe-fetch.js";
import { createDohResolver } from "./resolve.js";
import { normalizeTarget } from "./site.js";
import * as store from "./store.js";
import { currentPeriod } from "../lib/http.js";

export const MONTHLY_SCAN_LIMIT = 10;

/** Builds the fetcher for this deployment. `resolve`/`fetchImpl` are injectable for tests. */
export function scanFetcher(env, overrides = {}) {
  return createSafeFetcher({
    resolve: overrides.resolve ?? createDohResolver({ fetchImpl: overrides.fetchImpl }),
    fetchImpl: overrides.fetchImpl,
    maxBytes: 512 * 1024,
    timeoutMs: 10_000,
    maxRedirects: 5,
  });
}

function pageSourceForWebmcp(scan) {
  const sources = [];
  // The scanner keeps only metadata from the home page; WebMCP detection needs the raw text,
  // which scanSite exposes through resources.home.markdown/source when available.
  if (scan.resources.home?.source) sources.push({ url: scan.resources.home.url, text: scan.resources.home.source });
  return sources;
}

/**
 * Performs and records a scan for an authenticated tenant.
 * `fetcher` lets a test drive the whole flow without the network.
 */
export async function runScan({ env, tenantId, target, fetcher }) {
  const period = currentPeriod();
  if (await store.countScansThisPeriod(env.DB, tenantId, period) >= MONTHLY_SCAN_LIMIT) {
    throw Object.assign(new Error(`Monthly scan limit (${MONTHLY_SCAN_LIMIT}) reached for this account.`),
      { status: 429, code: "scan_limit" });
  }
  const origin = normalizeTarget(target);
  const safe = fetcher ?? scanFetcher(env);
  // Refuse a private target before recording anything: it is not a public website at all.
  // Addresses inside redirects are re-checked per hop and refused as failed probes instead.
  await assertSafeTarget(origin, await safe.resolveAddresses(origin.hostname));
  const scanId = await store.createScan(env.DB, { tenantId, target: origin.href, origin: origin.origin });

  await store.recordEvidence(env.DB, { tenantId, scanId, event: "scan.initiated",
    payload: { target: origin.href, static_only: true, browser_verification: "unavailable" } });

  try {
    const scan = await scanSite(origin.href, { fetcher: safe });
    await store.recordEvidence(env.DB, { tenantId, scanId, event: "scan.sources_discovered",
      payload: {
        probes: scan.probes.length,
        sources: scan.probes.filter((probe) => probe.state === "discovered").map((probe) => new URL(probe.url).pathname),
        failed: scan.probes.filter((probe) => probe.state === "failed").length,
      } });

    const readiness = assessReadiness(scan, { webmcpSources: pageSourceForWebmcp(scan) });
    await store.recordEvidence(env.DB, { tenantId, scanId, event: "scan.checks_executed",
      payload: { capabilities: readiness.capabilities.length, findings: readiness.findings.length,
        overall_state: readiness.overall_state, browser_verification: "unavailable" } });

    const artifacts = generateArtifacts(scan);
    const result = {
      scan: {
        target: scan.target, origin: scan.origin, host: scan.host, scheme: scan.scheme,
        observed_at: scan.observed_at, static_only: true, browser_verification: "unavailable",
        probes: scan.probes.map((probe) => ({ path: new URL(probe.url).pathname, status: probe.status, state: probe.state, note: probe.note })),
      },
      // The home page's raw source is scanning input, not a report field.
      resources: { ...scan.resources, home: scan.resources.home && Object.fromEntries(
        Object.entries(scan.resources.home).filter(([key]) => key !== "source")) },
      readiness,
      artifacts: artifacts.artifacts.map((artifact) => ({
        id: artifact.id, path: artifact.path, media_type: artifact.media_type, valid: artifact.valid,
        problems: artifact.problems, note: artifact.note ?? null, content: artifact.content,
      })),
      limitations: readiness.limitations,
    };

    await store.replaceFindings(env.DB, { tenantId, scanId, findings: readiness.findings });
    await store.replaceArtifacts(env.DB, { tenantId, scanId, artifacts: artifacts.artifacts });
    await store.finishScan(env.DB, { tenantId, scanId, readiness, result });
    await store.recordEvidence(env.DB, { tenantId, scanId, event: "scan.completed",
      payload: { overall_state: readiness.overall_state, overall_score: readiness.overall_score,
        artifacts: artifacts.artifacts.map((artifact) => `${artifact.id}:${artifact.valid ? "valid" : "invalid"}`) } });
    return { id: scanId, ...result };
  } catch (error) {
    const code = String(error?.code ?? "scan_failed");
    await store.finishScan(env.DB, { tenantId, scanId, state: "failed", error: code });
    await store.recordEvidence(env.DB, { tenantId, scanId, event: "scan.failed", payload: { code } });
    if (error?.status) throw error;
    throw Object.assign(new Error("The scan could not be completed."), { status: 502, code });
  }
}
