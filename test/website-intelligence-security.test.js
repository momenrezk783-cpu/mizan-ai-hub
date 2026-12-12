import assert from "node:assert/strict";
import test from "node:test";
import {
  createSafeFetcher, isBlockedIPv4, isBlockedIPv6, isPublicAddress,
  assertSafeTarget, readLimited, securityLimits,
} from "../src/website-intelligence/safe-fetch.js";
import { parseRobots, isAllowed, normalizeTarget, sameOrigin } from "../src/website-intelligence/site.js";
import { STATES, rank, weakest, atLeast, finding } from "../src/website-intelligence/contracts.js";
import { validateToolDescriptor, webmcpTemplate, discoverWebmcpStatic } from "../src/website-intelligence/webmcp.js";
import { assessMcp, endpointHostAllowed } from "../src/website-intelligence/mcp.js";
import { generateLlmsTxt, generateJsonLd } from "../src/website-intelligence/artifacts.js";

/* ------------------------------------------------------------------ address policy */

test("private, loopback, link-local and reserved addresses are refused", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1"]) {
    assert.equal(isBlockedIPv4(address), true, address);
  }
  assert.equal(isBlockedIPv4("93.184.216.34"), false);
  assert.equal(isBlockedIPv4("8.8.8.8"), false);
  for (const address of ["::1", "::", "fe80::1", "fc00::1", "ff02::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2001:db8::1"]) {
    assert.equal(isBlockedIPv6(address), true, address);
  }
  assert.equal(isBlockedIPv6("2606:4700:4700::1111"), false);
  assert.equal(isPublicAddress("not-an-ip"), false);
});

test("a target is refused for bad schemes, credentials, ports and unresolved names", () => {
  const publicV4 = ["93.184.216.34"];
  for (const url of ["file:///etc/passwd", "ftp://example.com/x", "gopher://example.com/"]) {
    assert.throws(() => assertSafeTarget(url, publicV4), { code: "unsafe_scheme" });
  }
  // No credentials in URLs.
  assert.throws(() => assertSafeTarget("https://user:pass@example.com/", publicV4), { code: "unsafe_url" });
  // Only 80 and 443.
  assert.throws(() => assertSafeTarget("https://example.com:8443/", publicV4), { code: "unsafe_port" });
  // A name that did not resolve is refused rather than guessed at.
  assert.throws(() => assertSafeTarget("https://example.com/", []), { code: "unresolved_host" });
  assert.throws(() => assertSafeTarget("https://example.com/", ["10.0.0.1"]), { code: "private_address" });
  // One private address among public ones refuses the whole name.
  assert.throws(() => assertSafeTarget("https://example.com/", ["93.184.216.34", "127.0.0.1"]), { code: "private_address" });
  // Aliteral loopback is refused even when it resolves to itself.
  assert.throws(() => assertSafeTarget("http://127.0.0.1/", null), { code: "private_address" });
  assert.equal(assertSafeTarget("https://example.com/", publicV4).href, "https://example.com/");
});

test("every redirect hop is revalidated, so a public name cannot bounce to a private one", async () => {
  const contacted = [];
  const fetcher = createSafeFetcher({
    resolve: async (host) => (host === "public.test" ? ["93.184.216.34"] : ["127.0.0.1"]),
    fetchImpl: async (url) => {
      contacted.push(url);
      if (url.includes("public.test")) return new Response(null, { status: 301, headers: { location: "http://internal.test/" } });
      return new Response("internal secret");
    },
  });
  await assert.rejects(fetcher.get("https://public.test/"), { code: "private_address" });
  assert.deepEqual(contacted, ["https://public.test/"]);
});

test("redirects off the scanned origin are refused when an allowlist is set", async () => {
  const fetcher = createSafeFetcher({
    resolve: async () => ["93.184.216.34"],
    allowedHosts: new Set(["public.test"]),
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "https://elsewhere.test/" } }),
  });
  await assert.rejects(fetcher.get("https://public.test/"), { code: "redirect_offsite" });
});

test("excessive redirects and oversized responses are bounded", async () => {
  let hops = 0;
  const looping = createSafeFetcher({
    resolve: async () => ["93.184.216.34"],
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: "/next" } }),
  });
  await assert.rejects(looping.get("https://example.test/"), { code: "too_many_redirects" });

  const big = createSafeFetcher({ resolve: async () => ["93.184.216.34"], maxBytes: 100,
    fetchImpl: async () => new Response("x".repeat(10_000), { headers: { "content-type": "text/plain" } }) });
  const response = await big.get("https://example.test/");
  assert.equal(response.bytes, 100);
  assert.equal(response.truncated, true);
  assert.equal(securityLimits.max_bytes, 512 * 1024);
  assert.equal(hops, 0);
});

test("readLimited caps a streamed body without buffering it all", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("a".repeat(60)));
      controller.enqueue(new TextEncoder().encode("b".repeat(60)));
      controller.close();
    },
  });
  const { text, bytes, truncated } = await readLimited(new Response(stream), 100);
  assert.equal(bytes, 100);
  assert.equal(truncated, true);
  assert.equal(text.length, 100);
});

/* ------------------------------------------------------------------ robots policy */

test("robots.txt is parsed as policy with most-specific-match rules", () => {
  const groups = parseRobots("User-agent: *\nDisallow: /private/\nAllow: /private/public\n\nUser-agent: GPTBot\nDisallow: /\n");
  assert.equal(isAllowed(groups, "some-crawler", "/private/x"), false);
  assert.equal(isAllowed(groups, "some-crawler", "/private/public/x"), true);
  assert.equal(isAllowed(groups, "some-crawler", "/"), true);
  assert.equal(isAllowed(groups, "GPTBot/1.0", "/anything"), false);
});

test("a target normalizes to one origin and stays there", () => {
  assert.equal(normalizeTarget("mizanconsult.com").href, "https://mizanconsult.com/");
  assert.equal(normalizeTarget("https://example.com/path?q=1#frag").href, "https://example.com/");
  assert.throws(() => normalizeTarget(""), { code: "invalid_target" });
  assert.throws(() => normalizeTarget("https://u:p@example.com/"), { code: "unsafe_url" });
  assert.equal(sameOrigin("https://example.com:443/a", "https://example.com"), true);
  assert.equal(sameOrigin("http://example.com/a", "https://example.com"), false);
  assert.equal(sameOrigin("https://evil.example.com/a", "https://example.com"), false);
});

/* ------------------------------------------------------------------ state honesty */

test("states are ordered from weakest to strongest and cannot be short-circuited", () => {
  assert.deepEqual([...STATES].slice(0, 3), ["unavailable", "failed", "discovered"]);
  assert.ok(rank("discovered") < rank("implemented"));
  assert.ok(rank("implemented") < rank("externally_verified"));
  assert.equal(weakest(["implemented", "discovered", "documented"]), "discovered");
  assert.equal(atLeast("documented", "discovered"), true);
  assert.equal(atLeast("discovered", "implemented"), false);
  assert.throws(() => rank("works"), TypeError);
  assert.throws(() => finding({ capability: "mcp_availability", state: "works", source: "https://x.test/", evidence: "e" }), TypeError);
  assert.throws(() => finding({ capability: "mcp_availability", state: "discovered", source: "", evidence: "e" }), TypeError);
});

/* ------------------------------------------------------------------ mcp vs webmcp */

test("MCP discovery is reported as discovered, never as a verified runtime", () => {
  const scan = { resources: { well_known: {
    mcp_ai_catalog: { url: "https://example.test/.well-known/ai-catalog.json", valid: true, content_type: "application/json" },
  } } };
  const mcp = assessMcp(scan);
  assert.equal(mcp.servers.length, 1);
  assert.equal(mcp.runtime_verified, false);
  assert.ok(mcp.findings.every((entry) => entry.state === "discovered"));
  assert.ok(!mcp.findings.some((entry) => ["tested", "deployed"].includes(entry.state)));
  assert.equal(endpointHostAllowed("https://mcp.example.test/x", "example.test"), true);
  assert.equal(endpointHostAllowed("https://other.test/x", "example.test"), false);
});

test("WebMCP static discovery caps at documented and says execution is unverified", () => {
  const html = '<script>document.modelContext.registerTool({name:"x"})</script>';
  const result = discoverWebmcpStatic([{ url: "https://example.test/", text: html }], { origin: "https://example.test" });
  assert.equal(result.found, true);
  assert.equal(result.observations[0].state, "documented");
  assert.equal(result.observations[0].execution, "unverified");
  assert.equal(result.browser_verification, "unavailable");
  const none = discoverWebmcpStatic([{ url: "https://example.test/", text: "<html>plain</html>" }], { origin: "https://example.test" });
  assert.equal(none.found, false);
});

test("WebMCP tool descriptors are validated against the draft's required fields", () => {
  assert.deepEqual(validateToolDescriptor({ name: "book", description: "Book it", execute: () => {} }), []);
  assert.ok(validateToolDescriptor({ name: "", description: "" }).length >= 2);
  assert.ok(validateToolDescriptor({ name: "has space", description: "x" }).length >= 1);
  const template = webmcpTemplate({ origin: "https://example.test" });
  assert.equal(template.valid, true);
  assert.match(template.content, /document\.modelContext\.registerTool/);
  assert.match(template.content, /consequentialHint|readOnlyHint/);
});

/* ------------------------------------------------------------------ artifacts */

test("artifacts are validated before they are marked ready", () => {
  const scan = {
    origin: "https://example.test", host: "example.test", target: "https://example.test/",
    resources: {
      home: { title: "Example", og_description: "Example site" },
      openapi: { "/openapi.json": { url: "https://example.test/openapi.json" } },
      sitemap: { entries: ["https://example.test/", "https://example.test/about"] },
      well_known: {},
    },
  };
  const llms = generateLlmsTxt(scan);
  assert.equal(llms.valid, true);
  assert.match(llms.content, /^# Example\n\n> Example site/);
  assert.match(llms.content, /## API/);
  const jsonLd = generateJsonLd(scan);
  assert.equal(jsonLd.valid, true);
  assert.match(jsonLd.content, /schema\.org/);
  const broken = generateLlmsTxt({ ...scan, resources: { ...scan.resources, home: null } });
  assert.equal(broken.valid, true); // a fallback summary is still a valid llms.txt
});
