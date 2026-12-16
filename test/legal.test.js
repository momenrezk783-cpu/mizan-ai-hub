// The central legal documents: content, bilingual rendering, discovery and safe markup.
//
// These assert what a reader and a crawler actually receive: both languages of the same
// document at stable URLs, every product covered, and unresolved legal items marked rather
// than invented.

import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import { legalPage, inline } from "../src/legal/pages.js";
import { LEGAL_DOCUMENTS } from "../src/legal/content.js";

const ORIGIN = "https://ai.mizanconsult.com";
const env = { ALLOWED_ORIGINS: "*", ENVIRONMENT: "test" };

function get(path, headers = {}) {
  return worker.fetch(new Request(ORIGIN + path, { headers }), env, {});
}

const browser = (path, lang) =>
  get(path + (lang ? `?lang=${lang}` : ""), { accept: "text/html,application/xhtml+xml" });

const PRODUCTS = ["Mizan Voice", "Mizan AI Hub", "Mizan OS"];

/* ------------------------------------------------------------------------------- routes */

test("privacy and terms are served at stable AI Hub URLs in English by default", async () => {
  for (const path of ["/privacy", "/terms"]) {
    const response = await browser(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /text\/html/, path);
    const html = await response.text();
    assert.match(html, /<html lang="en" dir="ltr">/, path);
    for (const product of PRODUCTS) assert.ok(html.includes(product), `${path} is missing ${product}`);
  }
});

test("the Arabic version is the same document with ?lang=ar", async () => {
  for (const path of ["/privacy", "/terms"]) {
    const response = await browser(path, "ar");
    assert.equal(response.status, 200, path);
    const html = await response.text();
    assert.match(html, /<html lang="ar" dir="rtl">/, path);
    assert.match(html, /hreflang="en"/, path);
    for (const product of PRODUCTS) assert.ok(html.includes(product), `${path} is missing ${product}`);
  }
});

test("both documents stay reachable without a database binding", async () => {
  for (const path of ["/privacy", "/terms"]) {
    const response = await get(path, { accept: "text/html" });
    assert.equal(response.status, 200, path);
  }
});

/* ------------------------------------------------------------------------------ content */

test("the privacy policy states verified data flows, providers and retention", async () => {
  const ar = await (await browser("/privacy", "ar")).text();
  const en = await (await browser("/privacy")).text();

  assert.match(ar, /Deepgram/);
  assert.match(ar, /Gradium/);
  assert.match(ar, /OpenRouter/);
  assert.match(ar, /Cloudflare/);
  assert.match(ar, /Composio/);
  assert.match(ar, /180 يومًا/);
  assert.match(ar, /365 يومًا/);
  assert.match(ar, /whatsapp_inbox/);
  assert.match(ar, /خارج مصر/);

  assert.match(en, /Deepgram/);
  assert.match(en, /180 days/);
  assert.match(en, /outside Egypt/);
  assert.match(en, /no self-service account deletion or data export/i);
});

test("the terms state the verified commercial behavior and Egyptian law", async () => {
  const ar = await (await browser("/terms", "ar")).text();
  const en = await (await browser("/terms", "en")).text();

  assert.match(ar, /30 يومًا/);
  assert.match(ar, /Paymob/);
  assert.match(ar, /القانون المصري/);
  assert.match(ar, /15–30 دقيقة/);
  assert.match(ar, /المستهلك/);
  assert.match(ar, /الوصول المبكر/);

  assert.match(en, /30 days/);
  assert.match(en, /Egyptian law/);
  assert.match(en, /15–30 minutes/);
  assert.match(en, /consumer/i);
  assert.match(en, /early access/i);
});

test("unresolved legal and business information is marked, not invented", async () => {
  for (const document of ["privacy", "terms"]) {
    for (const lang of ["ar", "en"]) {
      const html = await (await browser("/" + document, lang)).text();
      assert.match(html, lang === "ar" ? /قرار مالك مطلوب/ : /Owner decision required/, document);
      assert.doesNotMatch(html, /\bTODO\b|\bTBD\b|XXX|\[insert/i, document);
    }
  }
});

test("no page claims legal compliance or a certification", async () => {
  const en = await (await browser("/privacy")).text();
  const ar = await (await browser("/privacy", "ar")).text();

  assert.doesNotMatch(en, /guaranteed compliance|we are compliant|certified under/i);
  assert.doesNotMatch(ar, /نضمن الامتثال|ممتثلون تمامًا|حاصلون على شهادة/i);
  assert.match(en, /claims no ISO, SOC 2 or similar certification/);
  assert.match(ar, /لا تحمل هذه الصفحة شهادة ISO أو SOC 2/);
});

test("every section is present in both languages and links to the other document", () => {
  for (const doc of Object.values(LEGAL_DOCUMENTS)) {
    for (const section of doc.sections) {
      assert.ok(section.title.ar && section.title.en, `${doc.id}/${section.id} title`);
      for (const entry of section.blocks) {
        if (entry.text) assert.ok(entry.text.ar && entry.text.en, `${doc.id}/${section.id} text`);
        if (entry.items) for (const item of entry.items) assert.ok(item.ar && item.en, `${doc.id}/${section.id} item`);
        if (entry.rows) for (const row of entry.rows) for (const cell of row) assert.ok(cell.ar && cell.en, `${doc.id}/${section.id} cell`);
      }
    }
    const page = legalPage({ document: doc.id, language: "ar", baseUrl: ORIGIN });
    assert.match(page, doc.id === "privacy" ? /href="\/terms"/ : /href="\/privacy"/);
  }
});

/* ------------------------------------------------------------------------------ markup */

test("content links allow only https, mailto and same-site paths", () => {
  assert.match(inline("[docs](/docs)"), /<a href="\/docs">docs<\/a>/);
  assert.match(inline("[mail](mailto:info@mizanconsult.com)"), /<a href="mailto:info@mizanconsult.com">mail<\/a>/);
  assert.doesNotMatch(inline("[bad](javascript:alert(1))"), /<a/);
  assert.doesNotMatch(inline("[bad](//evil.example)"), /<a/);
  assert.match(inline("<script>alert(1)</script>"), /&lt;script&gt;/);
  assert.doesNotMatch(inline("<script>alert(1)</script>"), /<script>/);
});

/* --------------------------------------------------------------------------- discovery */

test("legal documents are advertised in robots, sitemap, llms.txt and the JSON index", async () => {
  const robots = await (await get("/robots.txt")).text();
  assert.match(robots, /Allow: \/privacy\$/);
  assert.match(robots, /Allow: \/privacy\?lang=ar\$/);
  assert.match(robots, /Allow: \/terms\$/);

  const sitemap = await (await get("/sitemap.xml")).text();
  assert.match(sitemap, /<loc>https:\/\/ai\.mizanconsult\.com\/privacy<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/ai\.mizanconsult\.com\/privacy\?lang=ar<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/ai\.mizanconsult\.com\/terms<\/loc>/);

  const llms = await (await get("/llms.txt")).text();
  assert.match(llms, /\[Privacy Policy \(English\)\]\(https:\/\/ai\.mizanconsult\.com\/privacy\)/);
  assert.match(llms, /\[Terms of Use \(English\)\]\(https:\/\/ai\.mizanconsult\.com\/terms\)/);

  const index = await (await get("/", { accept: "application/json" })).json();
  assert.equal(index.pages.privacy, `${ORIGIN}/privacy`);
  assert.equal(index.pages.terms, `${ORIGIN}/terms`);
});

test("canonical links follow each page's default language", async () => {
  const en = await browser("/privacy");
  assert.equal(en.headers.get("content-language"), "en");
  assert.match(en.headers.get("link"), /<https:\/\/ai\.mizanconsult\.com\/privacy>; rel="canonical"/);
  assert.match(en.headers.get("link"), /hreflang="ar"/);

  const ar = await browser("/terms", "ar");
  assert.equal(ar.headers.get("content-language"), "ar");
  assert.match(ar.headers.get("link"), /<https:\/\/ai\.mizanconsult\.com\/terms\?lang=ar>; rel="canonical"/);
  assert.match(ar.headers.get("link"), /hreflang="en"/);
});

test("a markdown client gets a pointer to the full document, not the AI Hub overview", async () => {
  const response = await get("/privacy", { accept: "text/markdown", "accept-language": "en" });
  assert.match(response.headers.get("content-type"), /^text\/markdown/);
  assert.equal(response.headers.get("content-language"), "en");
  const text = await response.text();
  assert.match(text, /Mizan Privacy Policy/);
  assert.match(text, /https:\/\/ai\.mizanconsult\.com\/privacy/);
  assert.match(text, /https:\/\/ai\.mizanconsult\.com\/privacy\?lang=ar/);
});
