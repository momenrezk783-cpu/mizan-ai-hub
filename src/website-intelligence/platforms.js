// Optional platform adapters.
//
// The generic HTTP-first scanner needs none of these. In Phase 1 an adapter only reports
// readiness: what the site already publishes that the platform's crawler or AI feature could
// use, and what is missing. No adapter holds a credential, calls a provider API, or changes a
// customer's configuration. `configured` is false everywhere until a separate integration is
// authorized and built.

const SIGNALS = [
  ["robots_txt", (scan) => Boolean(scan.resources.robots)],
  ["sitemap", (scan) => Boolean(scan.resources.sitemap?.documents?.length)],
  ["llms_txt", (scan) => Boolean(scan.resources.llms_txt)],
  ["markdown_negotiation", (scan) => Boolean(scan.resources.markdown_negotiation?.honored)],
  ["structured_data", (scan) => (scan.resources.home?.json_ld_blocks ?? 0) > 0],
  ["canonical", (scan) => Boolean(scan.resources.home?.canonical)],
  ["open_graph", (scan) => Boolean(scan.resources.home?.og_title)],
  ["openapi", (scan) => Boolean(scan.resources.openapi?.["/openapi.json"] || scan.resources.openapi?.["/swagger.json"])],
];

function detect(scan, hints) {
  const platform = scan.resources.home?.platform_hints ?? {};
  return hints.some(([key, test]) => (test ? test(platform) : Boolean(platform[key])));
}

const ADAPTERS = Object.freeze([
  { id: "cloudflare", label: "Cloudflare", hints: [["cf_ray"], ["server", (value) => /cloudflare/i.test(value ?? "")]],
    note: "Readiness only. A Cloudflare AI Search crawl configuration is the account owner's action, never taken here." },
  { id: "wordpress", label: "WordPress", hints: [["powered_by", (value) => /wordpress/i.test(value ?? "")], ["via"]],
    note: "Readiness only. No plugin is installed and no site configuration is changed." },
  { id: "shopify", label: "Shopify", hints: [["shopify"]],
    note: "Readiness only. No theme or app configuration is changed." },
  { id: "vercel", label: "Vercel", hints: [["vercel"]],
    note: "Readiness only. No project configuration is changed." },
  { id: "netlify", label: "Netlify", hints: [["netlify"]],
    note: "Readiness only. No site configuration is changed." },
  { id: "github", label: "GitHub", hints: [["github_pages"]],
    note: "Readiness only. Repository changes require separate authorization and are proposed as a branch and pull request." },
  { id: "custom", label: "Custom website", hints: [], note: "The generic scanner applies; no platform integration is configured." },
]);

/**
 * One entry per designed adapter. `detected` is evidence from public response headers, not a
 * verified account ownership; `configured` is whether an integration exists, which is false.
 */
export function assessPlatforms(scan) {
  return ADAPTERS.map((adapter) => {
    const detected = adapter.id === "custom" ? true : detect(scan, adapter.hints);
    return Object.freeze({
      id: adapter.id,
      label: adapter.label,
      detected: adapter.id === "custom" ? "generic" : detected,
      configured: false,
      adapter: "readiness_only",
      readiness: Object.fromEntries(SIGNALS.map(([name, test]) => {
        let value = false;
        try { value = Boolean(test(scan)); } catch { value = false; }
        return [name, value];
      })),
      note: adapter.note,
    });
  });
}

export const adapterSignals = Object.freeze(SIGNALS.map(([name]) => name));
