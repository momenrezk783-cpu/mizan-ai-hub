// Agent Readiness Engine.
//
// Turns a scan into per-capability states and findings. The rubric is fixed and documented
// here so a report can be argued with:
//
//   absent                -> unavailable
//   present but invalid   -> failed
//   a valid declaration   -> discovered
//   a document that describes what it offers -> documented
//   an HTTP exchange we actually performed and that worked -> implemented
//
// A scan never yields tested, deployed or externally_verified for a site's own capabilities:
// we do not run their test suites, we are not an independent verifier, and "deployed" for a
// tool means its runtime is live, which only a protocol exchange in browser or runtime could
// show. Declared is not done, and this engine refuses to say otherwise.

import { finding, rank, weakest, CAPABILITIES } from "./contracts.js";
import { assessMcp } from "./mcp.js";
import { discoverWebmcpStatic } from "./webmcp.js";
import { assessPlatforms } from "./platforms.js";

const SCORE_BY_STATE = Object.freeze({
  unavailable: 0, failed: 10, discovered: 40, documented: 60,
  implemented: 80, tested: 90, deployed: 95, externally_verified: 100,
});

function capabilityScore(state) {
  return SCORE_BY_STATE[state] ?? 0;
}

/** Assesses a completed scan. Returns findings and one state per capability. */
export function assessReadiness(scan, { webmcpSources = [] } = {}) {
  const findings = [];
  const add = (entry) => { findings.push(entry); return entry; };
  const at = scan.observed_at;
  const origin = scan.origin;
  const home = scan.resources.home;
  const openapi = scan.resources.openapi ?? {};
  const wellKnown = scan.resources.well_known ?? {};
  const sitemap = scan.resources.sitemap ?? { documents: [], entries: [] };

  // ---- discoverability: can a crawler find its way around at all?
  let discoverability = "unavailable";
  if (scan.resources.robots) {
    discoverability = "documented";
    add(finding({ capability: "discoverability", state: "documented", source: `${origin}/robots.txt`,
      evidence: `robots.txt served with ${scan.resources.robots.groups} group(s)`,
      detail: "Crawler policy is published. It is a convention, not access control.", observedAt: at }));
  } else {
    add(finding({ capability: "discoverability", state: "unavailable", severity: "medium", source: `${origin}/robots.txt`,
      evidence: "no robots.txt (HTTP 200 not returned)", detail: "Crawlers assume full access, but there is no published policy or sitemap pointer.", observedAt: at }));
  }
  if (sitemap.documents.length) {
    discoverability = "implemented";
    add(finding({ capability: "discoverability", state: "implemented", source: sitemap.documents[0].url,
      evidence: `sitemap served (${sitemap.documents.length} document(s), ${sitemap.entries.length} entries)`,
      detail: "A sitemap was actually fetched, so URL discovery works over HTTP.", observedAt: at }));
  } else {
    add(finding({ capability: "discoverability", state: "unavailable", severity: "low", source: `${origin}/sitemap.xml`,
      evidence: "no sitemap.xml and none advertised in robots.txt", detail: "Agents must guess URLs.", observedAt: at }));
  }

  // ---- content accessibility: can the content be read, and in a machine-friendly form?
  let content = "unavailable";
  if (home?.status === 200) {
    content = "implemented";
    add(finding({ capability: "content_accessibility", state: "implemented", source: home.url,
      evidence: `home page served 200 (${home.content_type ?? "unknown type"})`, observedAt: at }));
    if (home.canonical) {
      add(finding({ capability: "content_accessibility", state: "documented", source: home.url,
        evidence: `canonical URL declared: ${home.canonical}`.slice(0, 200), observedAt: at }));
    }
    if (home.robots_meta && /noindex/i.test(home.robots_meta)) {
      add(finding({ capability: "content_accessibility", state: "implemented", severity: "medium", source: home.url,
        evidence: `meta robots: ${home.robots_meta}`, detail: "The home page asks crawlers not to index it.", observedAt: at }));
    }
  } else {
    content = "failed";
    add(finding({ capability: "content_accessibility", state: "failed", severity: "high", source: `${origin}/`,
      evidence: home ? `home page returned HTTP ${home.status}` : "home page could not be fetched", observedAt: at }));
  }
  const negotiation = scan.resources.markdown_negotiation;
  if (negotiation?.honored) {
    content = "implemented";
    add(finding({ capability: "content_accessibility", state: "implemented", source: negotiation.url ?? origin,
      evidence: "text/markdown returned when requested via Accept", detail: "Agents can request a token-efficient representation.", observedAt: at }));
  } else if (negotiation) {
    add(finding({ capability: "content_accessibility", state: "unavailable", severity: "low", source: origin,
      evidence: `Accept: text/markdown returned ${negotiation.content_type ?? "no content type"}`,
      detail: "Markdown content negotiation is not supported; agents must parse HTML.", observedAt: at }));
  }

  // ---- AI crawler readiness: are agents welcome, and given a map?
  let crawler = "unavailable";
  if (scan.robots) {
    crawler = "documented";
    add(finding({ capability: "ai_crawler_readiness", state: "documented", source: `${origin}/robots.txt`,
      evidence: "robots.txt defines crawler groups", detail: "Whether named AI crawlers are allowed is a policy decision recorded in robots.txt.", observedAt: at }));
  }
  if (scan.resources.llms_txt) {
    crawler = "implemented";
    add(finding({ capability: "ai_crawler_readiness", state: "implemented", source: scan.resources.llms_txt.url,
      evidence: `llms.txt served (${scan.resources.llms_txt.lines} lines)`, observedAt: at }));
  } else {
    add(finding({ capability: "ai_crawler_readiness", state: "unavailable", severity: "low", source: `${origin}/llms.txt`,
      evidence: "no llms.txt", detail: "Agents have no curated index of the site's key content.", observedAt: at }));
  }

  // ---- structured business data
  let structured = "unavailable";
  if (home?.json_ld_blocks > 0) {
    const valid = home.json_ld_valid;
    structured = valid === home.json_ld_blocks ? "documented" : "failed";
    add(finding({ capability: "structured_business_data", state: structured, severity: valid ? "info" : "medium",
      source: home.url, evidence: `${home.json_ld_blocks} JSON-LD block(s), ${valid} valid`,
      detail: valid ? "Machine-readable facts are present. Validity was checked as JSON only, not against Schema.org types." : "Some JSON-LD blocks are not valid JSON and will be ignored.", observedAt: at }));
  } else {
    add(finding({ capability: "structured_business_data", state: "unavailable", severity: "medium", source: home?.url ?? `${origin}/`,
      evidence: "no JSON-LD blocks on the home page", detail: "Services, prices and organization facts are not machine-readable.", observedAt: at }));
  }
  if (home?.og_title) {
    add(finding({ capability: "structured_business_data", state: "documented", source: home.url,
      evidence: "Open Graph metadata present", observedAt: at }));
  }

  // ---- API discoverability
  let api = "unavailable";
  const openapiDoc = Object.values(openapi).find((entry) => entry.kind === "openapi");
  if (openapiDoc) {
    api = "documented";
    add(finding({ capability: "api_discoverability", state: "documented", source: openapiDoc.url,
      evidence: `OpenAPI document served${openapiDoc.version ? ` (${openapiDoc.version})` : ""}`,
      detail: "An API contract is published. Its operations were not called.", observedAt: at }));
  }
  if (wellKnown.api_catalog) {
    api = "documented";
    add(finding({ capability: "api_discoverability", state: "documented", source: wellKnown.api_catalog.url,
      evidence: "API linkset catalog served (RFC 9727)", observedAt: at }));
  }
  const linkedApi = (home?.link_headers ?? []).find((entry) => ["service-desc", "describedby", "api-catalog"].includes(entry.rel));
  if (linkedApi) {
    api = "documented";
    add(finding({ capability: "api_discoverability", state: "documented", source: home.url,
      evidence: `Link header rel="${linkedApi.rel}" -> ${linkedApi.url}`.slice(0, 200),
      detail: "The relation is declared in an HTTP header. The linked document was not necessarily fetched.", observedAt: at }));
  }
  if (!openapiDoc && !wellKnown.api_catalog && !linkedApi) {
    add(finding({ capability: "api_discoverability", state: "unavailable", severity: "low", source: `${origin}/openapi.json`,
      evidence: "no OpenAPI document or API catalog found", observedAt: at }));
  }

  // ---- authentication documentation
  let auth = "unavailable";
  const authDoc = Object.values(openapi).find((entry) => entry.kind === "authentication_document");
  if (authDoc) {
    auth = "documented";
    add(finding({ capability: "authentication_documentation", state: "documented", source: authDoc.url,
      evidence: "authentication document served", detail: "How to obtain credentials is described, not tested.", observedAt: at }));
  } else if (wellKnown.oauth_metadata || wellKnown.oauth_resource_metadata) {
    auth = "documented";
    const entry = wellKnown.oauth_metadata ?? wellKnown.oauth_resource_metadata;
    add(finding({ capability: "authentication_documentation", state: "documented", source: entry.url,
      evidence: "OAuth metadata served", observedAt: at }));
  } else {
    add(finding({ capability: "authentication_documentation", state: "unavailable", severity: "low", source: `${origin}/auth.md`,
      evidence: "no authentication document or OAuth metadata found", observedAt: at }));
  }

  // ---- MCP availability (separate from WebMCP)
  const mcp = assessMcp(scan);
  findings.push(...mcp.findings);
  let mcpState = "unavailable";
  if (mcp.servers.length) mcpState = weakest(mcp.servers.map((server) => (server.declared.valid === false ? "failed" : "discovered")));
  if (!mcp.servers.length) {
    add(finding({ capability: "mcp_availability", state: "unavailable", severity: "info", source: `${origin}/.well-known/ai-catalog.json`,
      evidence: "no MCP discovery document found", detail: "The MCP runtime was not contacted either way.", observedAt: at }));
  }

  // ---- A2A availability
  let a2a = "unavailable";
  const card = wellKnown.a2a_agent_card ?? wellKnown.a2a_agent_card_legacy;
  if (card) {
    a2a = card.valid === false ? "failed" : "documented";
    add(finding({ capability: "a2a_availability", state: a2a, severity: card.valid === false ? "medium" : "info", source: card.url,
      evidence: `A2A agent card served${card.name ? `: ${card.name}` : ""}${Number.isInteger(card.skills) ? `, ${card.skills} skill(s)` : ""}`,
      detail: "The card describes an agent. Messaging it (JSON-RPC) was not attempted.", observedAt: at }));
  } else {
    add(finding({ capability: "a2a_availability", state: "unavailable", severity: "info", source: `${origin}/.well-known/agent-card.json`,
      evidence: "no A2A agent card found", observedAt: at }));
  }

  // ---- WebMCP discoverability (static only, separate from MCP)
  const webmcp = discoverWebmcpStatic(webmcpSources, { origin });
  let webmcpState = "unavailable";
  if (webmcp.found) {
    webmcpState = "documented";
    for (const observation of webmcp.observations) {
      add(finding({ capability: "webmcp_discoverability", state: "documented", source: observation.source,
        evidence: observation.evidence, detail: "A WebMCP API reference is in page source. Tool registration and execution require a browser and were not verified.",
        observedAt: at, staticOnly: true }));
    }
  } else {
    add(finding({ capability: "webmcp_discoverability", state: "unavailable", severity: "info", source: home?.url ?? `${origin}/`,
      evidence: "no WebMCP API reference in fetched source", detail: "WebMCP tools registered after page load are invisible to HTTP scanning.",
      observedAt: at, staticOnly: true }));
  }

  // ---- commerce discoverability
  let commerce = "unavailable";
  const commerceEntry = wellKnown.commerce_ucp ?? wellKnown.commerce_acp;
  if (commerceEntry) {
    commerce = commerceEntry.valid === false ? "failed" : "documented";
    add(finding({ capability: "commerce_discoverability", state: commerce, severity: commerceEntry.valid === false ? "medium" : "info",
      source: commerceEntry.url, evidence: `commerce profile served${commerceEntry.version ? ` (version ${commerceEntry.version})` : ""}`,
      detail: "A commerce profile declares capabilities. No checkout was performed.", observedAt: at }));
  } else {
    add(finding({ capability: "commerce_discoverability", state: "unavailable", severity: "info", source: `${origin}/.well-known/ucp`,
      evidence: "no commerce discovery profile found", observedAt: at }));
  }

  // ---- technical health
  let technical = "unavailable";
  const failedProbes = scan.probes.filter((probe) => probe.state === "failed");
  if (scan.scheme === "https" && home?.status === 200) {
    technical = failedProbes.length ? "documented" : "implemented";
    add(finding({ capability: "technical_health", state: technical, severity: failedProbes.length ? "low" : "info", source: origin,
      evidence: `HTTPS home page served 200; ${failedProbes.length} probe(s) failed`,
      detail: failedProbes.length ? `Failed: ${failedProbes.slice(0, 5).map((probe) => new URL(probe.url).pathname).join(", ")}` : "", observedAt: at }));
  } else {
    technical = "failed";
    add(finding({ capability: "technical_health", state: "failed", severity: "high", source: origin,
      evidence: scan.scheme === "https" ? "home page did not return 200" : "the site is not served over HTTPS", observedAt: at }));
  }
  if (scan.scheme !== "https") {
    add(finding({ capability: "technical_health", state: "failed", severity: "high", source: origin,
      evidence: `scheme is ${scan.scheme}`, detail: "Agent traffic should be HTTPS-only.", observedAt: at }));
  }

  const states = {
    discoverability, content_accessibility: content, ai_crawler_readiness: crawler,
    structured_business_data: structured, api_discoverability: api,
    authentication_documentation: auth, mcp_availability: mcpState, a2a_availability: a2a,
    webmcp_discoverability: webmcpState, commerce_discoverability: commerce, technical_health: technical,
  };

  // The overall state is the weakest capability: a site is only as ready as its weakest link.
  const overall = weakest(CAPABILITIES.map((capability) => states[capability]));
  const score = Math.round(CAPABILITIES.reduce((sum, capability) => sum + capabilityScore(states[capability]), 0) / CAPABILITIES.length);

  return Object.freeze({
    overall_state: overall,
    overall_score: score,
    score_rubric: "mean of per-capability scores: unavailable 0, failed 10, discovered 40, documented 60, implemented 80",
    capabilities: CAPABILITIES.map((capability) => ({ capability, state: states[capability], score: capabilityScore(states[capability]) })),
    findings: findings.sort((left, right) => rank(right.state) - rank(left.state) ||
      ["critical", "high", "medium", "low", "info"].indexOf(left.severity) - ["critical", "high", "medium", "low", "info"].indexOf(right.severity)),
    mcp,
    webmcp,
    // Optional adapters: readiness information only, none configured.
    platforms: assessPlatforms(scan),
    // What the scan could not establish, stated rather than omitted.
    limitations: [
      "browser_verification: unavailable",
      "JavaScript-rendered content, runtime tool registration and tool execution were not tested.",
      "Declarations are reported as discovered or documented, never as tested or deployed.",
    ],
  });
}
