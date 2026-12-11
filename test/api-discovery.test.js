import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

const origin = "https://ai.mizanconsult.com";
const CATALOG = "/.well-known/api-catalog";
const OPENAPI = "/openapi.json";
const AUTH = "/auth.md";
const call = (path, init, overrides, host = origin) => worker.fetch(new Request(host + path, init), {
  COMMERCIAL_MODE: "early-access", ...overrides,
}, {});

test("canonical RFC 9727 Linkset is discoverable from public HTTP responses", async () => {
  const home = await call("/");
  const link = home.headers.get("link");
  assert.match(link, /<https:\/\/ai\.mizanconsult\.com\/\.well-known\/api-catalog>; rel="api-catalog"/);
  assert.match(link, /rel="service-desc"/);
  assert.match(link, /hreflang="ar"/);
  const catalog = await call(CATALOG, { headers: { accept: "application/linkset+json" } });
  assert.equal(catalog.status, 200);
  assert.match(catalog.headers.get("content-type"), /^application\/linkset\+json; profile="https:\/\/www\.rfc-editor\.org\/info\/rfc9727"/);
  const { linkset } = await catalog.json();
  assert.equal(linkset[0].anchor, origin + "/v1/services");
  assert.equal(linkset[0]["service-desc"][0].href, origin + OPENAPI);
  assert.equal(linkset[1].anchor, origin + CATALOG);
  assert.ok(linkset[1].item.some(({ href }) => href === origin + "/v1/catalog"));
  assert.ok(linkset[1].item.every(({ href }) => !href.endsWith("/v1/models") && !href.includes("/chat/completions")));
  const foreign = await call(CATALOG, undefined, undefined, "https://other.example");
  assert.equal((await foreign.json()).linkset[0]["service-desc"][0].href, origin + OPENAPI);
});

test("OpenAPI describes actual safe public and key-authenticated operations only", async () => {
  const res = await call(OPENAPI);
  assert.equal(res.status, 200);
  const spec = await res.json();
  assert.equal(spec.openapi, "3.1.2");
  assert.equal(spec.servers[0].url, origin);
  assert.equal(spec.components.securitySchemes.MizanApiKey.scheme, "bearer");
  assert.deepEqual(spec.paths["/v1/models"].get.security, [{ MizanApiKey: [] }]);
  assert.deepEqual(spec.paths["/v1/chat/completions"].post.security, [{ MizanApiKey: [] }]);
  assert.ok(spec.paths["/v1/ai/chat/completions"].post.deprecated);
  const schema = spec.paths["/v1/chat/completions"].post.requestBody.content["application/json"].schema;
  assert.equal(schema.properties.response_format.properties.type.const, "text");
  assert.equal(schema.properties.stream.const, false);
  for (const path of Object.keys(spec.paths)) {
    assert.doesNotMatch(path, /^\/v1\/(?:account|admin|tools|keys|usage|webhooks|mcp)\b/);
  }
  const skills = await call("/v1/marketplace");
  assert.equal(skills.status, 200);
  const { skills: published } = await skills.json();
  assert.ok(published.length > 0);
  assert.ok(published.every(skill => skill.kind === "instruction" && !("instruction" in skill) && !skill.permissions.length));
  const didFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ data: [
      { id: "fixture/test-model", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: "0.0000001", completion: "0.0000003" } },
    ] });
    const quotes = await call("/v1/catalog");
    assert.equal(quotes.status, 200);
    const body = await quotes.json();
    assert.equal(body.currency, "EGP");
    assert.equal(body.quote_only, true);
    assert.equal(body.models[0].id, "fixture/test-model");
  } finally {
    globalThis.fetch = didFetch;
  }
  for (const path of ["/v1/models", "/v1/chat/completions", "/v1/ai/chat/completions"]) {
    const response = await call(path, { method: path.endsWith("/models") ? "GET" : "POST" });
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("link"), null);
  }
});

test("legacy mode does not advertise managed-only paths or a bilingual docs representation it lacks", async () => {
  const spec = await (await call(OPENAPI, undefined, { COMMERCIAL_MODE: undefined })).json();
  assert.deepEqual(Object.keys(spec.paths).sort(), ["/v1/ai/chat/completions", "/v1/pricing", "/v1/services"]);
  const r = await call(CATALOG, undefined, { COMMERCIAL_MODE: undefined });
  assert.doesNotMatch(await r.text(), /\/v1\/(?:status|models|catalog|marketplace)|lang=ar/);
  const auth = await (await call(AUTH, undefined, { COMMERCIAL_MODE: undefined })).text();
  assert.doesNotMatch(auth, /lang=ar|التوثيق بالعربي/);
  assert.match(auth, /التوثيق بالإنجليزي\]\(https:\/\/ai\.mizanconsult\.com\/docs\)/);
});

test("Auth.md documents human approval and bearer access rather than agent registration", async () => {
  const r = await call(AUTH);
  assert.match(r.headers.get("content-type"), /^text\/markdown/);
  const text = await r.text();
  assert.match(text, /does \*\*not\*\* offer automated agent registration/);
  assert.match(text, /Authorization: Bearer <key>/);
  assert.match(text, /تعليمات الوصول بالعربي/);
  assert.match(text, /التوثيق بالعربي\]\(https:\/\/ai\.mizanconsult\.com\/docs\?lang=ar\)/);
  const head = await call(AUTH, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-type"), r.headers.get("content-type"));
  assert.equal(await head.text(), "");
  assert.equal((await call(AUTH, { method: "POST" })).status, 404);
});

test("public developer docs stay bilingual; no discovery headers on identity-bearing or private requests", async () => {
  for (const [path, expected] of [["/docs", /currently in early access/], ["/docs?lang=ar", /المتاح بوصول مبكر/]]) {
    const res = await call(path);
    const text = await res.text();
    assert.match(text, expected);
    assert.match(text, /href="\/v1\/marketplace"/);
    assert.match(text, /Zoho CRM/);
    assert.match(text, /Operational verification is pending|التحقق التشغيلي لسه مطلوب/);
    assert.match(text, /href="\/openapi\.json"/);
    assert.match(res.headers.get("link"), /rel="api-catalog"/);
  }
  for (const headers of [{ cookie: "session=fixture" }, { authorization: "Bearer fixture" }]) {
    const r = await call("/docs", { headers });
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("link"), null);
  }
  for (const path of ["/account", "/admin/commercial", "/v1/account", "/does-not-exist"]) {
    const r = await call(path);
    assert.equal(r.headers.get("link"), null);
  }
});
