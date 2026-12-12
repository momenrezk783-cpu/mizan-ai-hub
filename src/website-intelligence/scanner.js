// HTTP-first discovery of the machine-readable surface of one public website.
//
// Every probe is same-origin (except the platform metadata files the specs put on the origin
// itself), goes through the SSRF-checked fetcher, is recorded whether or not it finds
// anything, and respects robots.txt for the paths it walks. A discovered document is parsed
// only far enough to summarize it; nothing here executes code from the target.

import { createSafeFetcher } from "./safe-fetch.js";
import { normalizeTarget, parseRobots, isAllowed, resolveWithin, sitemapUrls } from "./site.js";
import { probeResult } from "./contracts.js";

// Paths published by specs at an origin, in the order a report should list them.
export const WELL_KNOWN = Object.freeze([
  { path: "/.well-known/ai-catalog.json", kind: "mcp_ai_catalog", accept: "application/ai-catalog+json, application/json" },
  { path: "/server-card", kind: "mcp_server_card", accept: "application/mcp-server-card+json, application/json" },
  { path: "/.well-known/mcp.json", kind: "mcp_json", accept: "application/json" },
  { path: "/.well-known/mcp-server", kind: "mcp_server_manifest", accept: "application/json" },
  { path: "/.well-known/agent-card.json", kind: "a2a_agent_card", accept: "application/json" },
  { path: "/.well-known/agent.json", kind: "a2a_agent_card_legacy", accept: "application/json" },
  { path: "/.well-known/agent-skills/index.json", kind: "agent_skills_index", accept: "application/json" },
  { path: "/.well-known/api-catalog", kind: "api_catalog", accept: "application/linkset+json, application/json" },
  { path: "/.well-known/ucp", kind: "commerce_ucp", accept: "application/json" },
  { path: "/.well-known/acp.json", kind: "commerce_acp", accept: "application/json" },
  { path: "/.well-known/oauth-authorization-server", kind: "oauth_metadata", accept: "application/json" },
  { path: "/.well-known/oauth-protected-resource", kind: "oauth_resource_metadata", accept: "application/json" },
]);

const MAX_SITEMAP_DOCUMENTS = 3;
const MAX_SITEMAP_ENTRIES = 500;

/** A small JSON probe with the shape summary the report needs, not the whole document. */
function summarizeJson(kind, text) {
  let value;
  try { value = JSON.parse(text); } catch { return { valid: false, note: "not valid JSON" }; }
  const keys = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).slice(0, 20) : [];
  const summary = { valid: true, type: Array.isArray(value) ? "array" : typeof value, keys };
  if (kind.startsWith("mcp") && value) {
    summary.has_servers = Array.isArray(value.servers) ||
      Boolean(value.remotes || value.endpoint || value.url || value.name);
    summary.transport = value.transport ?? value.remotes?.[0]?.transport ?? null;
  }
  if (kind.startsWith("a2a") && value) {
    summary.name = typeof value.name === "string" ? value.name.slice(0, 120) : null;
    summary.skills = Array.isArray(value.skills) ? value.skills.length : null;
    summary.interfaces = Array.isArray(value.supportedInterfaces) ? value.supportedInterfaces.length : null;
  }
  if (kind === "agent_skills_index" && value) {
    summary.skills = Array.isArray(value.skills) ? value.skills.length : null;
    summary.schema = typeof value.$schema === "string" ? value.$schema : null;
  }
  if (kind === "commerce_ucp" && value) {
    summary.version = value.ucp?.version ?? null;
    summary.services = value.ucp?.services ? Object.keys(value.ucp.services).length : 0;
  }
  if (kind === "commerce_acp" && value) {
    summary.protocol = value.protocol?.name ?? null;
    summary.version = value.protocol?.version ?? null;
  }
  return summary;
}

function htmlMetadata(text) {
  const head = text.slice(0, 200_000);
  const pick = (pattern) => head.match(pattern)?.[1]?.trim() ?? null;
  const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const links = [...head.matchAll(/<link\b[^>]*>/gi)].map((match) => match[0]);
  const linkFor = (rel) => links.map((tag) => {
    const relMatch = /rel\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!relMatch || !relMatch[1].toLowerCase().split(/\s+/).includes(rel)) return null;
    return /href\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1] ?? null;
  }).find(Boolean) ?? null;
  const jsonLd = [...head.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => match[1]);
  const metaContent = (name) => {
    const tag = head.match(new RegExp(`<meta\\b[^>]*(?:name|property)\\s*=\\s*["']${name}["'][^>]*>`, "i"))?.[0];
    return tag ? /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? null : null;
  };
  return {
    title: title ? title.replace(/\s+/g, " ").slice(0, 200) : null,
    canonical: linkFor("canonical"),
    alternate_markdown: links.find((tag) => /type\s*=\s*["']text\/markdown["']/i.test(tag)) ? "declared" : null,
    json_ld_blocks: jsonLd.length,
    json_ld_valid: jsonLd.filter((block) => { try { JSON.parse(block); return true; } catch { return false; } }).length,
    og_title: metaContent("og:title"),
    og_description: metaContent("og:description"),
    robots_meta: metaContent("robots"),
    viewport: Boolean(metaContent("viewport")),
    hreflang: [...head.matchAll(/<link\b[^>]*hreflang\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]),
  };
}

/**
 * Scans one site and returns raw discovery. Always resolves: individual probe failures are
 * recorded, never thrown, so one broken resource cannot hide the rest of the scan.
 */
export async function scanSite(target, { fetcher, now = () => new Date().toISOString() } = {}) {
  const origin = normalizeTarget(target);
  const safe = fetcher ?? createSafeFetcher();
  const observedAt = now();
  const probes = [];
  const resources = {};
  const notes = [];
  let robots = null;

  const get = async (path, { accept = "*/*", label = path, allowOutsidePolicy = false } = {}) => {
    const url = resolveWithin(origin, path);
    if (!url) { probes.push(probeResult({ url: new URL(path, origin).href, status: null, state: "unavailable", note: "off-origin reference refused" })); return null; }
    if (!allowOutsidePolicy && robots && !isAllowed(robots.groups, "mizan-website-intelligence", url.pathname)) {
      probes.push(probeResult({ url: url.href, status: null, state: "unavailable", note: "disallowed by robots.txt policy" }));
      return null;
    }
    try {
      const response = await safe.get(url.href, { accept });
      probes.push(probeResult({ url: response.url, status: response.status, state: response.status === 200 ? "discovered" : "unavailable",
        note: response.truncated ? "truncated at the size limit" : "", contentType: response.contentType, bytes: response.bytes }));
      return response;
    } catch (error) {
      probes.push(probeResult({ url: url.href, status: null, state: "failed", note: String(error?.code ?? error?.message ?? "request failed") }));
      return null;
    }
  };

  // robots.txt first: it decides what else may be walked, and its sitemap lines seed discovery.
  const robotsResponse = await get("/robots.txt", { accept: "text/plain", allowOutsidePolicy: true });
  if (robotsResponse?.status === 200) {
    robots = { groups: parseRobots(robotsResponse.text), sitemaps: sitemapUrls(robotsResponse.text) };
    resources.robots = { url: robotsResponse.url, groups: robots.groups.length, sitemaps: robots.sitemaps,
      // Named crawler groups are the site's published policy toward those agents.
      agents: [...new Set(robots.groups.flatMap((group) => group.agents))].slice(0, 20) };
  } else {
    resources.robots = null;
  }

  // The home page: HTML metadata is the richest single source.
  const home = await get("/", { accept: "text/html, application/xhtml+xml;q=0.9, text/markdown;q=0.8" });
  if (home?.status === 200) {
    const isHtml = /text\/html|application\/xhtml/i.test(home.contentType ?? "");
    // HTTP Link headers (RFC 8288) published on the home response, e.g. rel="api-catalog".
    const linkHeaders = [...String(home.headers?.get?.("link") ?? "").matchAll(/<([^>]+)>\s*;\s*([^,<]*)/g)]
      .map((match) => ({ url: match[1], params: match[2].trim().slice(0, 200) }))
      .map(({ url, params }) => ({ url, rel: /rel\s*=\s*"?([^";]+)"?/i.exec(params)?.[1]?.trim() ?? null }))
      .filter((entry) => entry.rel)
      .slice(0, 20);
    resources.home = {
      url: home.url,
      status: 200,
      content_type: home.contentType,
      markdown: /text\/markdown/i.test(home.contentType ?? ""),
      link_headers: linkHeaders,
      content_signal: home.headers?.get?.("content-signal") ?? null,
      // Public response headers that identify a hosting platform. Values are truncated.
      platform_hints: Object.fromEntries(Object.entries({
        server: home.headers?.get?.("server"),
        via: home.headers?.get?.("via"),
        powered_by: home.headers?.get?.("x-powered-by"),
        cf_ray: home.headers?.has?.("cf-ray") ? "present" : null,
        vercel: home.headers?.has?.("x-vercel-id") ? "present" : null,
        netlify: home.headers?.has?.("x-nf-request-id") ? "present" : null,
        shopify: home.headers?.get?.("x-shopify-stage"),
        github_pages: home.headers?.has?.("x-github-request-id") ? "present" : null,
      }).filter(([, value]) => value).map(([key, value]) => [key, String(value).slice(0, 100)])),
      // Raw source kept for static WebMCP declaration detection; never echoed in reports.
      source: home.truncated ? home.text : home.text.slice(0, 200_000),
      ...(isHtml ? htmlMetadata(home.text) : {}),
    };
    if (isHtml) {
      // Declared alternates (e.g. a Markdown representation) are probed, not assumed.
      const alt = /<link\b[^>]*type\s*=\s*["']text\/markdown["'][^>]*href\s*=\s*["']([^"']+)["']/i.exec(home.text)?.[1];
      if (alt) {
        const response = await get(alt, { accept: "text/markdown" });
        resources.markdown_alternate = response ? { url: response.url, status: response.status, content_type: response.contentType } : null;
      }
    }
  } else {
    resources.home = home ? { url: home.url, status: home.status, content_type: home.contentType } : null;
  }

  // Markdown content negotiation: ask the home URL for text/markdown explicitly.
  const negotiated = await safe.get(origin.href, { accept: "text/markdown" }).catch(() => null);
  resources.markdown_negotiation = negotiated
    ? { status: negotiated.status, content_type: negotiated.contentType, honored: /text\/markdown/i.test(negotiated.contentType ?? "") }
    : { status: null, content_type: null, honored: false };

  for (const path of ["/llms.txt", "/llms-full.txt"]) {
    const response = await get(path, { accept: "text/plain" });
    resources[path.slice(1).replace(".", "_").replace("-", "_")] = response?.status === 200
      ? { url: response.url, status: 200, bytes: response.bytes, lines: response.text.split("\n").length }
      : null;
  }

  // sitemap.xml plus any advertised by robots.txt, following a sitemap index one level.
  const sitemapCandidates = [...new Map(["/sitemap.xml", ...(robots?.sitemaps ?? [])]
    .map((candidate) => [new URL(candidate, origin).href, candidate])).values()].slice(0, MAX_SITEMAP_DOCUMENTS);
  const sitemapEntries = [];
  const sitemaps = [];
  for (const candidate of sitemapCandidates) {
    const response = await get(candidate, { accept: "application/xml, text/xml" });
    if (response?.status !== 200) continue;
    const isIndex = /<sitemapindex\b/i.test(response.text);
    const locs = [...response.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((match) => match[1]);
    sitemaps.push({ url: response.url, index: isIndex, entries: locs.length });
    if (isIndex && sitemaps.length <= MAX_SITEMAP_DOCUMENTS) {
      for (const child of locs.slice(0, 2)) {
        const nested = await get(child, { accept: "application/xml, text/xml" });
        if (nested?.status === 200) {
          sitemaps.push({ url: nested.url, index: false, entries: [...nested.text.matchAll(/<loc>/gi)].length });
          sitemapEntries.push(...[...nested.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((match) => match[1]));
        }
      }
    } else {
      sitemapEntries.push(...locs);
    }
  }
  resources.sitemap = { documents: sitemaps, entries: [...new Set(sitemapEntries)].slice(0, MAX_SITEMAP_ENTRIES) };

  // OpenAPI and machine-readable API/authentication documents.
  for (const path of ["/openapi.json", "/swagger.json", "/openapi.yaml", "/auth.md"]) {
    const accept = path.endsWith(".md") ? "text/markdown, text/plain" : "application/json, application/yaml, text/yaml";
    const response = await get(path, { accept });
    if (response?.status === 200) {
      resources.openapi ??= {};
      resources.openapi[path] = path.endsWith(".md")
        ? { url: response.url, status: 200, kind: "authentication_document", bytes: response.bytes }
        : { url: response.url, status: 200, kind: "openapi", bytes: response.bytes,
          version: /"openapi"\s*:\s*"([^"]+)"/.exec(response.text.slice(0, 4000))?.[1] ?? null };
    }
  }

  // Platform metadata at the origin. Each is recorded only when it actually answers.
  const wellKnown = {};
  for (const entry of WELL_KNOWN) {
    const response = await get(entry.path, { accept: entry.accept });
    if (!response || response.status !== 200) continue;
    wellKnown[entry.kind] = { url: response.url, status: 200, content_type: response.contentType,
      ...(entry.kind === "api_catalog" ? { linkset: /linkset/i.test(response.text) } : summarizeJson(entry.kind, response.text)) };
  }
  resources.well_known = wellKnown;

  return Object.freeze({
    target: origin.href,
    origin: origin.origin,
    host: origin.hostname,
    scheme: origin.protocol.replace(":", ""),
    observed_at: observedAt,
    robots: robots ? { groups: robots.groups.length, sitemaps: robots.sitemaps } : null,
    resources,
    probes,
    // Which parts of the scan were pure HTTP and which would need a browser to go further.
    static_only: true,
    browser_verification: "unavailable",
    notes,
  });
}
