import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

const env = { COMMERCIAL_MODE: "early-access", ALLOWED_ORIGINS: "https://client.example" };
function get(path, { method = "GET", headers, bindings = env } = {}) {
  return worker.fetch(new Request("https://test-origin.example" + path, { method, headers }), bindings, {});
}

test("robots defines explicit public-only discovery and does not authorize training", async () => {
  const res = await get("/robots.txt");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /^text\/plain/);
  const body = await res.text();
  assert.match(body, /User-agent: \*\nDisallow: \//);
  assert.match(body, /Allow: \/docs\?lang=ar\$/);
  assert.match(body, /Content-Signal: search=yes, ai-input=yes, ai-train=no/);
  for (const agent of ["GPTBot", "ClaudeBot", "Google-Extended"]) {
    assert.ok(body.includes("User-agent: " + agent + "\nDisallow: /\n"));
  }
  assert.match(body, /Sitemap: https:\/\/ai\.mizanconsult\.com\/sitemap\.xml/);
  assert.doesNotMatch(body, /Allow: .*?(?:account|admin|console)/i);
  assert.equal(await (await get("/robots.txt", {method: "HEAD"})).text(), "");
});

test("sitemap hosts public bilingual canonicals and llms.txt omits unsupported execution", async () => {
  const res = await get("/sitemap.xml");
  assert.match(res.headers.get("content-type"), /^application\/xml/);
  const xml = await res.text();
  assert.match(xml, /<loc>https:\/\/ai\.mizanconsult\.com\/docs\?lang=ar<\/loc>/);
  assert.match(xml, /hreflang="ar" href="https:\/\/ai\.mizanconsult\.com\/docs\?lang=ar"/);
  assert.doesNotMatch(xml, /test-origin|\/account|\/admin|\/console/);
  const legacy = await (await get("/sitemap.xml", {bindings: {}})).text();
  // Managed-only pages stay out of the legacy sitemap; the legal documents are bilingual in
  // every deployment, so their Arabic alternate is expected.
  assert.doesNotMatch(legacy, /marketplace/);
  assert.match(legacy, /<loc>https:\/\/ai\.mizanconsult\.com\/privacy<\/loc>/);
  assert.match(legacy, /<loc>https:\/\/ai\.mizanconsult\.com\/privacy\?lang=ar<\/loc>/);
  const llms = await get("/llms.txt");
  assert.match(llms.headers.get("content-type"), /^text\/plain/);
  assert.match(llms.headers.get("content-signal"), /ai-train=no/);
  const text = await llms.text();
  assert.match(text, /Mizan Voice/);
  assert.match(text, /Mizan API Gate/);
  assert.match(text, /Mizan AI Management OS/);
  assert.doesNotMatch(text, /\/v1\/account|\/v1\/admin|provider_token|secret/i);
});

test("GET /docs is bilingual HTML or Markdown, with canonical metadata and cache isolation", async () => {
  const res = await get("/docs?lang=ar&utm_source=test", {
    headers: { Accept: "text/markdown", Origin: "https://client.example" },
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /^text\/markdown/);
  assert.equal(res.headers.get("content-language"), "ar");
  assert.equal(res.headers.get("content-signal"), "search=yes, ai-input=yes, ai-train=no");
  assert.equal(res.headers.get("access-control-allow-origin"), "https://client.example");
  assert.match(res.headers.get("vary"), /\borigin\b/i);
  assert.match(res.headers.get("vary"), /\baccept\b/i);
  assert.match(res.headers.get("cache-control"), /no-store/);
  assert.match(res.headers.get("link"), /<https:\/\/ai\.mizanconsult\.com\/docs\?lang=ar>; rel="canonical"/);
  assert.match(res.headers.get("link"), /<https:\/\/ai\.mizanconsult\.com\/\.well-known\/api-catalog>; rel="api-catalog"/);
  assert.match(res.headers.get("link"), /<https:\/\/ai\.mizanconsult\.com\/openapi\.json>; rel="service-desc"/);
  assert.match(res.headers.get("link"), /<https:\/\/ai\.mizanconsult\.com\/auth\.md>; rel="describedby"/);
  assert.doesNotMatch(res.headers.get("link"), /utm_source|test-origin/);
  assert.match(await res.text(), /توثيق المطورين/);

  const html = await get("/docs?lang=ar", { headers: { Accept: "text/html, text/markdown;q=0.5" } });
  assert.match(html.headers.get("content-type"), /^text\/html/);
  assert.equal(html.headers.get("content-language"), "ar");
  assert.match(html.headers.get("cache-control"), /no-store/);
  assert.match(await html.text(), /<html lang="ar" dir="rtl">/);
  const declined = await get("/docs", { headers: { Accept: "text/markdown;q=0,*/*" } });
  assert.match(declined.headers.get("content-type"), /^text\/html/);
  assert.equal(declined.headers.get("content-language"), "en");
});

test("root API JSON remains available and Markdown cannot alter private or credentialed routes", async () => {
  const root = await get("/", { headers: { Accept: "application/json" } });
  assert.match(root.headers.get("content-type"), /^application\/json/);
  assert.match(root.headers.get("vary"), /accept/i);
  assert.match(root.headers.get("cache-control"), /no-store/);
  assert.equal((await root.json()).name, "Mizan AI Hub");

  for (const credentials of [{ Cookie: "expired=1" }, { Authorization: "Bearer invalid" }]) {
    const res = await get("/docs", { headers: { Accept: "text/markdown", ...credentials } });
    assert.match(res.headers.get("content-type"), /^text\/html/);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("link"), null);
    assert.equal(res.headers.get("content-signal"), null);
    assert.equal(res.headers.get("content-language"), null);
  }
  const models = await get("/v1/models", { headers: { Accept: "text/markdown" } });
  assert.equal(models.status, 401);
  assert.match(models.headers.get("content-type"), /^application\/json/);
  assert.equal((await models.json()).error.code, "missing_credentials");
  const account = await get("/account", { headers: { Accept: "text/markdown" } });
  assert.match(account.headers.get("content-type"), /^text\/html/);
  assert.doesNotMatch(account.headers.get("vary") ?? "", /accept/i);
  assert.equal(account.headers.get("content-signal"), null);
});
