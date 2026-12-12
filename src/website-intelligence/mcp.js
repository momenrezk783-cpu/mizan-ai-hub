// MCP server discovery, separate from WebMCP.
//
// What can be proven over HTTP without speaking the MCP protocol is exactly this: a discovery
// document exists at a known location and declares a server. That is `discovered`. The
// document's own claim ("tools are available here") is `documented` at best. Establishing
// `implemented` would require a protocol handshake (initialize + tools/list), which this
// scanner does not perform yet, so it never claims it.
//
// The Hub's own /v1/mcp/* routes answer 501: a deployed gateway manifest is not a runtime.

import { finding } from "./contracts.js";

const CANDIDATES = [
  { kind: "mcp_ai_catalog", path: "/.well-known/ai-catalog.json", spec: "MCP Server Cards (SEP-2127) / AI Catalog" },
  { kind: "mcp_server_card", path: "/server-card", spec: "MCP Server Cards (SEP-2127)" },
  { kind: "mcp_json", path: "/.well-known/mcp.json", spec: "mcp.json discovery proposal (not final)" },
  { kind: "mcp_server_manifest", path: "/.well-known/mcp-server", spec: "draft-serra-mcp-discovery-uri (Internet-Draft)" },
];

/**
 * Cross-host endpoints are reported but not treated as verified: the manifest's endpoint host
 * must match or be a subdomain of the retrieval host, per the Internet-Draft's own rule.
 */
export function endpointHostAllowed(endpoint, retrievalHost) {
  try {
    const host = new URL(endpoint).hostname.toLowerCase();
    const base = retrievalHost.toLowerCase();
    return host === base || host.endsWith("." + base);
  } catch {
    return false;
  }
}

/** Turns discovered well-known documents into MCP availability findings. */
export function assessMcp(scan) {
  const found = scan.resources.well_known ?? {};
  const findings = [];
  const servers = [];
  for (const candidate of CANDIDATES) {
    const entry = found[candidate.kind];
    if (!entry) continue;
    servers.push({ kind: candidate.kind, url: entry.url, spec: candidate.spec, declared: entry });
    findings.push(finding({
      capability: "mcp_availability",
      // A declaration exists: discovered. Its server/tools are documented by the file itself.
      state: entry.valid === false ? "failed" : "discovered",
      severity: entry.valid === false ? "medium" : "info",
      confidence: "high",
      source: entry.url,
      evidence: `${candidate.kind} served (${entry.content_type ?? "unknown type"})`,
      detail: entry.valid === false
        ? "The discovery document was served but is not valid JSON, so nothing can be relied on from it."
        : `${candidate.spec}. Discovery only: the MCP runtime was not contacted, so tools are unverified.`,
    }));
  }
  return Object.freeze({
    servers,
    // A discovered server is not an implemented one.
    runtime_verified: false,
    findings,
    note: servers.length
      ? "MCP servers were declared by discovery documents. Protocol-level execution was not tested."
      : "No MCP discovery document was found at the standard locations.",
  });
}
