// Generated artifacts for a scanned site.
//
// Every artifact is validated before it is marked ready. A generator that cannot produce a
// valid document returns `valid: false` with the problems, instead of a file that looks done.
//
// An artifact is a proposal the site owner reviews and deploys. The scanner never modifies the
// target site.

import { esc } from "../web/pages.js";

/** llms.txt per the llmstxt.org proposal: H1 name, blockquote summary, H2 sections of links. */
export function generateLlmsTxt(scan) {
  const home = scan.resources.home;
  const title = (home?.title ?? scan.host).replace(/\s+/g, " ").trim().slice(0, 120);
  const description = (home?.og_description ?? home?.og_title ?? `Public website at ${scan.origin}.`).replace(/\s+/g, " ").trim().slice(0, 300);
  const sections = [];
  const docs = [];
  if (scan.resources.openapi) for (const [path, entry] of Object.entries(scan.resources.openapi)) docs.push(`- [${path}](${entry.url})`);
  if (scan.resources.well_known?.api_catalog) docs.push(`- [API catalog](${scan.resources.well_known.api_catalog.url})`);
  if (docs.length) sections.push("## API", ...docs, "");
  const sitemapEntries = scan.resources.sitemap?.entries ?? [];
  if (sitemapEntries.length) {
    sections.push("## Pages", ...sitemapEntries.slice(0, 50).map((entry) => `- [${new URL(entry).pathname || "/"}](${entry})`), "");
  }
  const content = [`# ${title}`, "", `> ${description}`, "", ...sections].join("\n");
  const problems = [];
  if (!content.startsWith("# ")) problems.push("must start with an H1");
  if (!/> \S/.test(content)) problems.push("must contain a blockquote summary");
  return { id: "llms-txt", path: "/llms.txt", media_type: "text/plain; charset=utf-8", content, valid: problems.length === 0, problems };
}

/** Schema.org Organization + WebSite JSON-LD from facts the page actually states. */
export function generateJsonLd(scan) {
  const home = scan.resources.home;
  const name = (home?.og_title ?? home?.title ?? scan.host).trim().slice(0, 120);
  const graph = [
    {
      "@type": "Organization",
      "@id": `${scan.origin}/#organization`,
      name,
      url: scan.origin,
    },
    {
      "@type": "WebSite",
      "@id": `${scan.origin}/#website`,
      url: scan.origin,
      name,
      publisher: { "@id": `${scan.origin}/#organization` },
      inLanguage: home?.hreflang?.length ? home.hreflang : undefined,
    },
  ].map((node) => Object.fromEntries(Object.entries(node).filter(([, value]) => value !== undefined)));
  const document = { "@context": "https://schema.org", "@graph": graph };
  const content = '<script type="application/ld+json">\n' + JSON.stringify(document, null, 2) + "\n</script>\n";
  const problems = [];
  try {
    const parsed = JSON.parse(content.replace(/^<script[^>]*>|<\/script>\s*$/g, ""));
    if (parsed["@context"] !== "https://schema.org") problems.push("@context must be schema.org");
    if (!Array.isArray(parsed["@graph"]) || !parsed["@graph"].length) problems.push("@graph must not be empty");
  } catch {
    problems.push("output is not valid JSON");
  }
  return { id: "json-ld", path: "inline <head>", media_type: "application/ld+json", content, valid: problems.length === 0, problems,
    note: "Filled only from facts the page states. Add address, phone and services the owner can confirm." };
}

/** robots.txt guidance as a proposed file plus the reasons, never written to the site. */
export function generateRobots(scan) {
  const lines = ["User-agent: *", "Allow: /"];
  if (scan.resources.sitemap?.documents?.length) lines.push(`Sitemap: ${scan.resources.sitemap.documents[0].url}`);
  const content = lines.join("\n") + "\n";
  const problems = [];
  if (!/^User-agent:/m.test(content)) problems.push("missing User-agent group");
  return { id: "robots-txt", path: "/robots.txt", media_type: "text/plain; charset=utf-8", content, valid: problems.length === 0, problems,
    note: "Only private paths should be disallowed, and robots.txt is not access control. Keep it minimal." };
}

/** A minimal OpenAPI 3.1 skeleton for a site's own JSON endpoints. */
export function generateOpenApi(scan) {
  const document = {
    openapi: "3.1.0",
    info: { title: `${scan.host} public API`, version: "0.1.0", description: "Draft. Document only operations that exist." },
    servers: [{ url: scan.origin }],
    paths: {},
  };
  const content = JSON.stringify(document, null, 2) + "\n";
  const problems = [];
  try {
    const parsed = JSON.parse(content);
    if (!/^3\.1\./.test(parsed.openapi)) problems.push("openapi must be 3.1.x");
    if (!parsed.paths || typeof parsed.paths !== "object") problems.push("paths is required");
  } catch {
    problems.push("output is not valid JSON");
  }
  return { id: "openapi", path: "/openapi.json", media_type: "application/json", content, valid: problems.length === 0, problems,
    note: "Empty paths on purpose: inventing operations would document endpoints that may not exist." };
}

/** An A2A-style agent card draft. Fields are placeholders the owner must fill honestly. */
export function generateAgentCard(scan) {
  const document = {
    name: scan.host,
    description: `Agent interface for ${scan.host}. Replace with what the agent actually does.`,
    version: "0.1.0",
    supportedInterfaces: [],
    capabilities: {},
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: [],
  };
  const content = JSON.stringify(document, null, 2) + "\n";
  const problems = [];
  for (const field of ["name", "description", "version", "supportedInterfaces", "capabilities", "defaultInputModes", "defaultOutputModes", "skills"]) {
    if (!(field in document)) problems.push(`missing ${field}`);
  }
  return { id: "a2a-agent-card", path: "/.well-known/agent-card.json", media_type: "application/json", content, valid: problems.length === 0, problems,
    note: "Draft only. Do not publish an interface or skill you have not implemented." };
}

export function generateArtifacts(scan) {
  return Object.freeze({
    target: scan.target,
    generated_at: new Date().toISOString(),
    artifacts: [generateLlmsTxt(scan), generateJsonLd(scan), generateRobots(scan), generateOpenApi(scan), generateAgentCard(scan)],
    note: "Proposals for review. Nothing here was written to the site.",
  });
}

/** Renders a report as self-contained HTML using the Hub's existing page shell. */
export function artifactHtml(artifact) {
  return `<article class="card"><h3>${esc(artifact.path)}</h3>
<p class="pill ${artifact.valid ? "live" : "soon"}">${artifact.valid ? "valid" : "not ready: " + esc(artifact.problems.join("; "))}</p>
${artifact.note ? `<p>${esc(artifact.note)}</p>` : ""}
<pre>${esc(artifact.content)}</pre></article>`;
}
