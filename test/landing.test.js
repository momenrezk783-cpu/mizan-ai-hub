// The product-led landing page: real routes, honest availability, both languages.
//
// These assert the rendered document, not the JavaScript: a claim that is not backed by the
// repository should fail here before it reaches a visitor.

import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import { landingPage } from "../src/web/landing.js";

const ORIGIN = "https://ai.mizanconsult.com";

function env(overrides = {}) {
  return {
    ENVIRONMENT: "test",
    COMMERCIAL_MODE: "early-access",
    ALLOWED_ORIGINS: "*",
    API_KEY_PEPPER: "test-pepper",
    ADMIN_TOKEN: "test-admin-token",
    ...overrides,
  };
}

function get(path, headers = {}) {
  return worker.fetch(new Request(ORIGIN + path, { headers }), env(), {});
}

const browser = (path) => get(path, { accept: "text/html,application/xhtml+xml" });

function hrefs(html) {
  return [...new Set([...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]))];
}

/* ------------------------------------------------------------------------------- routing */

test("the managed home page is the product landing, in English and Arabic", async () => {
  const en = await browser("/");
  assert.equal(en.status, 200);
  const enHtml = await en.text();
  assert.match(enHtml, /<html lang="en" dir="ltr">/);
  assert.match(enHtml, /One platform for models, tools and the work between them\./);
  assert.match(enHtml, /Mizan AI Hub/);
  assert.match(enHtml, /href="\?lang=ar"/);

  const ar = await browser("/?lang=ar");
  assert.equal(ar.status, 200);
  const arHtml = await ar.text();
  assert.match(arHtml, /<html lang="ar" dir="rtl">/);
  assert.match(arHtml, /منصة واحدة للنماذج والأدوات، والعمل الذي بينها\./);
  assert.match(arHtml, /href="\?lang=en"/);
});

test("the landing does not replace the account or docs routes", async () => {
  for (const path of ["/account", "/docs", "/console"]) {
    const response = await browser(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /text\/html/, path);
  }
});

/* ------------------------------------------------------------------------------ content */

test("capabilities and limits match the repository", async () => {
  const html = await (await browser("/")).text();

  for (const real of [
    "/v1/chat/completions", "/v1/ai/chat/completions", "/v1/models", "/v1/usage",
    "/v1/tools/call", "/v1/tools/receipt", "/v1/account/connections/connect",
    "/v1/account/website-intelligence", "/v1/free/models", "/v1/free/quota",
    "/openapi.json", "/.well-known/api-catalog", "/auth.md",
  ]) {
    assert.ok(html.includes(real), `missing real endpoint ${real}`);
  }

  for (const honest of [
    "MCP gateway", "BYOC", "Not supported", "Unavailable", "None claimed", "Not claimed",
    "Early access", "Per configuration", "Glass Box",
  ]) {
    assert.ok(html.includes(honest), `missing availability statement: ${honest}`);
  }
});

test("Arabic states the same limits as English", async () => {
  const html = await (await browser("/?lang=ar")).text();

  for (const honest of ["بوابة MCP", "BYOC", "غير مدعومة", "غير متاح", "لا ندعي", "وصول مبكر", "حسب الإعداد"]) {
    assert.ok(html.includes(honest), `missing Arabic availability statement: ${honest}`);
  }
});

test("no fabricated customers, testimonials, statistics or certifications", async () => {
  for (const path of ["/", "/?lang=ar"]) {
    const html = await (await browser(path)).text();
    assert.doesNotMatch(html, /trusted by|testimonial|case study|عملاء يثقون|شهادة موثقة/iu, path);
    assert.doesNotMatch(html, /\b\d+(?:\.\d+)?%\s+(?:of|uptime|success)/iu, path);
    assert.doesNotMatch(html, /\b(?:10x|99\.9)\b/u, path);
    assert.doesNotMatch(html, /ISO 27001 certified|SOC 2 certified|حاصلون على شهادة/iu, path);
  }
});

/* --------------------------------------------------------------------------------- links */

test("every internal link is a real route or an in-page anchor", async () => {
  const real = new Set([
    "/", "/docs", "/account", "/marketplace", "/website-intelligence", "/sovereignty",
    "/visibility", "/openapi.json", "/.well-known/api-catalog", "/auth.md", "/v1/status",
    "/v1/catalog", "/v1/services", "/privacy", "/terms",
  ]);
  for (const path of ["/", "/?lang=ar"]) {
    const html = await (await browser(path)).text();
    for (const href of hrefs(html)) {
      if (href.startsWith("#") || href.startsWith("?") || href.startsWith("mailto:") || href.startsWith("tel:")) continue;
      if (href.startsWith("https://")) {
        assert.equal(href, "https://www.mizanconsult.com/", path);
        continue;
      }
      assert.ok(href.startsWith("/"), `${path}: unexpected link ${href}`);
      const route = href.split("?")[0];
      assert.ok(real.has(route), `${path}: link to unknown route ${href}`);
    }
  }
});

/* ----------------------------------------------------------------------------- direction */

test("code is LTR on both pages while the Arabic layout is RTL", async () => {
  for (const ar of [false, true]) {
    const html = landingPage({ ar, baseUrl: ORIGIN });
    assert.match(html, /<pre dir="ltr">/);
    assert.match(html, ar ? /<html lang="ar" dir="rtl">/ : /<html lang="en" dir="ltr">/);
  }
});

/* ---------------------------------------------------------------------------- a11y/meta */

test("metadata, skip link and tab semantics are present", async () => {
  const html = await (await browser("/")).text();

  assert.match(html, /<meta property="og:title"/);
  assert.match(html, /<meta property="og:description"/);
  assert.match(html, /<meta property="og:locale" content="en_EG">/);
  assert.match(html, /<meta name="theme-color"/);
  assert.match(html, /class="mz-skip"/);
  assert.equal((html.match(/<h1\b/g) || []).length, 1);
  assert.match(html, /role="tablist"/);
  assert.match(html, /role="tab"/);
  assert.match(html, /aria-selected="true"/);
  assert.match(html, /role="tabpanel"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-controls="site-menu"/);
});
