import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { previewRuntime } from "../scripts/preview-runtime.mjs";
import { websiteIntelligencePage } from "../src/web/website-intelligence.js";
import worker from "../src/index.js";

test("the Website Intelligence page renders bilingually with RTL and a valid inline script", () => {
  for (const ar of [true, false]) {
    const page = websiteIntelligencePage({ baseUrl: "https://ai.example.com", ar });
    assert.match(page, ar ? /<html lang="ar" dir="rtl">/ : /<html lang="en" dir="ltr">/);
    assert.match(page, /\/v1\/account\/website-intelligence/);
    assert.match(page, ar ? /التحقق بالمتصفح/ : /Browser verification/i);
    assert.doesNotThrow(() => new vm.Script(page.split("<script>")[1].split("</script>")[0]));
  }
  const routed = worker.fetch(new Request("https://ai.example.com/website-intelligence"), {}, {});
  return routed.then(async (response) => {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^text\/html/);
    assert.match(await response.text(), /Website Intelligence/);
  });
});


// Real migrations, real SQLite, the real HTTP handlers. The only fake is the network: the
// scanner's fetcher is injected so the target site is a fixed, local document set.
function client(preview) {
  let cookie = "";
  return async (path, { method = "GET", body, headers = {} } = {}) => {
    const response = await preview.runtime.dispatchFetch(preview.origin + path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(method === "GET" ? {} : { origin: preview.origin }),
        ...(cookie ? { cookie } : {}), ...headers,
      },
    });
    if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
    const text = await response.text();
    return { status: response.status, headers: response.headers,
      data: response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : text };
  };
}

async function signIn(call, email) {
  const login = await call("/v1/account/login", { method: "POST", body: { email, locale: "en" } });
  assert.equal(login.status, 202, JSON.stringify(login.data));
  const token = new URLSearchParams(new URL(login.data.fixture_verification_url).hash.slice(1)).get("verify");
  assert.equal((await call("/v1/account/verify", { method: "POST", body: { token } })).status, 200);
}

/** A fake site: fixed documents keyed by path, served through the injected fetcher. */
function fakeSite(documents) {
  const fetched = [];
  const fetchImpl = async (url, init) => {
    fetched.push(url);
    const parsed = new URL(url);
    const path = parsed.pathname;
    const doc = documents[path];
    if (!doc) return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    const body = typeof doc === "function" ? doc(init) : doc;
    if (body === null) return new Response("not found", { status: 404 });
    return new Response(body.body, { status: body.status ?? 200, headers: { "content-type": body.type, ...(body.headers ?? {}) } });
  };
  const resolve = async (host) => (host === "example.test" ? ["93.184.216.34"] : ["127.0.0.1"]);
  return { fetchImpl, resolve, fetched };
}

test("website intelligence scans a site over HTTP, records evidence and generates validated artifacts", async (t) => {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  const call = client(preview);
  await signIn(call, "scanner@example.test");

  const site = fakeSite({
    "/robots.txt": { type: "text/plain", body: "User-agent: *\nAllow: /\nSitemap: https://example.test/sitemap.xml\n" },
    "/sitemap.xml": { type: "application/xml", body: '<?xml version="1.0"?><urlset><url><loc>https://example.test/</loc></url><url><loc>https://example.test/pricing</loc></url></urlset>' },
    "/": { type: "text/html", body: `<html><head><title>Example Clinic</title>
      <link rel="canonical" href="https://example.test/">
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"MedicalBusiness","name":"Example Clinic"}</script>
      <script>if (document.modelContext) document.modelContext.registerTool({name:"book",description:"Book a visit",execute:async()=>1});</script>
      </head><body>Clinic</body></html>` },
    "/llms.txt": { type: "text/plain", body: "# Example Clinic\n\n> Dental clinic in Cairo.\n" },
    "/openapi.json": { type: "application/json", body: '{"openapi":"3.1.0","info":{"title":"Clinic API","version":"1"},"paths":{}}' },
    "/.well-known/agent-card.json": { type: "application/json", body: '{"name":"Clinic agent","skills":[{"id":"book"}]}' },
    "/.well-known/ai-catalog.json": { type: "application/ai-catalog+json", body: '{"entries":[{"identifier":"urn:air:example.test:mcp:clinic","type":"application/mcp-server-card+json","url":"https://example.test/server-card"}]}' },
  });

  const { runScan } = await import("../src/website-intelligence/run.js");
  const { scanFetcher } = await import("../src/website-intelligence/run.js");
  const account = await preview.db.prepare("SELECT tenant_id FROM commercial_accounts WHERE email = ?").bind("scanner@example.test").first();
  // Drive runScan directly with the injected fetcher against the same real database.
  const result = await runScan({ env: { ...preview.bindings, DB: preview.db }, tenantId: account.tenant_id,
    target: "example.test", fetcher: scanFetcher({}, { fetchImpl: site.fetchImpl, resolve: site.resolve }) });

  assert.match(result.id, /^wsi_/);
  assert.equal(result.scan.browser_verification, "unavailable");
  assert.equal(result.scan.static_only, true);

  const byCapability = Object.fromEntries(result.readiness.capabilities.map((c) => [c.capability, c.state]));
  assert.equal(byCapability.discoverability, "implemented");
  assert.equal(byCapability.ai_crawler_readiness, "implemented"); // llms.txt actually fetched
  assert.equal(byCapability.structured_business_data, "documented");
  assert.equal(byCapability.api_discoverability, "documented");
  assert.equal(byCapability.a2a_availability, "documented");
  assert.equal(byCapability.mcp_availability, "discovered"); // declared, runtime not contacted
  assert.equal(byCapability.webmcp_discoverability, "documented"); // static only
  for (const state of Object.values(byCapability)) {
    assert.ok(!["tested", "deployed", "externally_verified"].includes(state), `scan must not claim ${state}`);
  }
  assert.equal(result.readiness.mcp.runtime_verified, false);

  // Findings carry traceable evidence with a source URL.
  assert.ok(result.readiness.findings.length > 0);
  for (const entry of result.readiness.findings) {
    assert.match(entry.source, /^https:\/\/example\.test/);
    assert.ok(entry.evidence.length > 0);
    assert.ok(entry.observed_at);
  }

  // Artifacts were validated before being stored as ready.
  const llms = result.artifacts.find((a) => a.id === "llms-txt");
  assert.equal(llms.valid, true);
  assert.match(llms.content, /^# Example Clinic/);

  // Read it back through the authenticated account API.
  const read = await call("/v1/account/website-intelligence/" + result.id);
  assert.equal(read.status, 200);
  assert.equal(read.data.scan.id, result.id);
  assert.ok(read.data.findings.length > 0);
  assert.ok(read.data.evidence.some((event) => event.event === "scan.initiated"));
  assert.ok(read.data.evidence.some((event) => event.event === "scan.completed"));
  const list = await call("/v1/account/website-intelligence");
  assert.equal(list.status, 200);
  assert.equal(list.data.scans[0].id, result.id);

  // Tenant isolation: another account cannot read this scan.
  const other = client(preview);
  await signIn(other, "other@example.test");
  assert.equal((await other("/v1/account/website-intelligence/" + result.id)).status, 404);
  assert.equal((await other("/v1/account/website-intelligence")).data.scans.length, 0);
});

test("website intelligence refuses private targets and off-origin redirects before connecting", async (t) => {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  const call = client(preview);
  await signIn(call, "ssrf@example.test");
  const account = await preview.db.prepare("SELECT tenant_id FROM commercial_accounts WHERE email = ?").bind("ssrf@example.test").first();
  const { runScan, scanFetcher } = await import("../src/website-intelligence/run.js");

  // A name resolving to loopback is refused.
  await assert.rejects(
    runScan({ env: { ...preview.bindings, DB: preview.db }, tenantId: account.tenant_id, target: "internal.test",
      fetcher: scanFetcher({}, { fetchImpl: async () => new Response("secret"), resolve: async () => ["127.0.0.1"] }) }),
    { code: "private_address" });

  // A public site that redirects to loopback is refused at the redirect, and loopback is never fetched.
  // The scan completes honestly: every probe that hit the redirect is recorded as failed.
  const contacted = [];
  const fetchImpl = async (url) => {
    contacted.push(url);
    if (url.startsWith("https://public.test/")) return new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } });
    return new Response("should not be reached");
  };
  const result = await runScan({ env: { ...preview.bindings, DB: preview.db }, tenantId: account.tenant_id, target: "public.test",
    fetcher: scanFetcher({}, { fetchImpl, resolve: async (host) => (host === "public.test" ? ["93.184.216.34"] : ["127.0.0.1"]) }) });
  assert.ok(contacted.every((url) => !url.includes("127.0.0.1")), "loopback must never be contacted");
  assert.ok(result.scan.probes.length > 0);
  assert.ok(result.scan.probes.every((probe) => probe.state === "failed" && probe.note === "private_address"));
  assert.equal(result.readiness.capabilities.find((entry) => entry.capability === "content_accessibility").state, "failed");
});
