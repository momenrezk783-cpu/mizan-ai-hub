// Renders the central legal documents.
//
// Every interpolated value is escaped. The only markup allowed inside content is the
// `[label](href)` form, and only for https, mailto and same-site paths, so a document can
// link to the product or an address without opening an HTML injection path.

import { esc, layout } from "../web/pages.js";
import { LEGAL_DOCUMENTS, LEGAL_VERSION } from "./content.js";

const LINK = /\[([^\]]+)\]\(((?:https?:\/\/[^)\s]+|mailto:[^)\s]+|\/(?!\/)[^)\s]*))\)/g;

export function inline(value) {
  return esc(value).replace(LINK, (_, label, href) => `<a href="${href}">${label}</a>`);
}

function block(entry, lang) {
  const text = entry.text ? entry.text[lang] ?? "" : "";
  switch (entry.type) {
    case "p":
      return `<p>${inline(text)}</p>`;
    case "h3":
      return `<h3>${inline(text)}</h3>`;
    case "note":
      return `<p class="note">${inline(text)}</p>`;
    case "owner":
      return `<p class="owner"><strong>${lang === "ar" ? "قرار مالك مطلوب" : "Owner decision required"}:</strong> ${inline(text)}</p>`;
    case "ul":
      return `<ul>${entry.items.map((item) => `<li>${inline(item[lang])}</li>`).join("")}</ul>`;
    case "table":
      return `<div class="table-scroll"><table><thead><tr>${entry.head
        .map((cell) => `<th>${inline(cell[lang])}</th>`)
        .join("")}</tr></thead><tbody>${entry.rows
        .map((row) => `<tr>${row.map((cell) => `<td>${inline(cell[lang])}</td>`).join("")}</tr>`)
        .join("")}</tbody></table></div>`;
    default:
      return "";
  }
}

export function legalPage({ document, language = "ar", baseUrl = "" }) {
  const doc = LEGAL_DOCUMENTS[document];
  if (!doc) throw new Error(`Unknown legal document: ${document}`);
  const ar = language === "ar";
  const lang = ar ? "ar" : "en";
  const other = ar ? "en" : "ar";
  const otherDoc = doc.id === "privacy" ? LEGAL_DOCUMENTS.terms : LEGAL_DOCUMENTS.privacy;
  const suffix = ar ? "" : "?lang=en";
  const switchHref = ar ? doc.path + "?lang=en" : doc.path;
  const switchLabel = ar ? "English" : "العربية";
  const contact = `<a href="mailto:info@mizanconsult.com">info@mizanconsult.com</a>`;

  const body = `
<main class="wrap legal">
  <header class="legal-head">
    <p class="pill">${esc(LEGAL_VERSION)}</p>
    <h1>${esc(doc.title[lang])}</h1>
    <p class="lead">${esc(doc.lead[lang])}</p>
    <p class="note">${esc(doc.products[lang])} · <a href="${switchHref}" hreflang="${other}" lang="${other}">${switchLabel}</a> · <a href="${otherDoc.path}${suffix}">${esc(otherDoc.title[lang])}</a></p>
  </header>

  <nav class="toc" aria-label="${ar ? "محتويات الوثيقة" : "Document contents"}">
    <strong>${ar ? "المحتويات" : "Contents"}</strong>
    <ol>${doc.sections.map((section) => `<li><a href="#${section.id}">${esc(section.title[lang])}</a></li>`).join("")}</ol>
  </nav>

  ${doc.sections.map((section) => `<section id="${section.id}">
    <h2>${esc(section.title[lang])}</h2>
    ${section.blocks.map((entry) => block(entry, lang)).join("\n    ")}
  </section>`).join("\n  ")}

  <footer class="legal-foot">
    <p class="note">${ar
      ? `الوثيقة المركزية لكل منتجات ميزان. أسئلة الخصوصية: ${contact}.`
      : `The central document for all Mizan products. Privacy questions: ${contact}.`}</p>
    <p class="note">${ar
      ? `النسخة ${LEGAL_VERSION} · <a href="/privacy">سياسة الخصوصية</a> · <a href="/terms">شروط الاستخدام</a> · <a href="/sovereignty">السيادة والخصوصية</a> · <a href="/docs">التوثيق</a>`
      : `Version ${LEGAL_VERSION} · <a href="/privacy?lang=en">Privacy Policy</a> · <a href="/terms?lang=en">Terms of Use</a> · <a href="/sovereignty">Sovereignty</a> · <a href="/docs">Documentation</a>`}</p>
  </footer>
</main>`;

  return layout({
    title: `${doc.title[lang]} — Mizan`,
    description: doc.lead[lang],
    body,
    baseUrl,
    language: lang,
    commercial: true,
  });
}
