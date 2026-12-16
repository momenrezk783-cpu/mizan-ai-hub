// Public, anonymous discovery only. Account and API authorization remain in the existing router.
const CANONICAL_ORIGIN = "https://ai.mizanconsult.com";
const CONTENT_SIGNALS = "search=yes, ai-input=yes, ai-train=no";
const TRAINING_AGENTS = ["GPTBot", "ClaudeBot", "Google-Extended"];

const corePages = ["/", "/docs", "/visibility", "/website-intelligence", "/sovereignty", "/privacy", "/terms"];
// The legal documents are bilingual but English-first, like every other bilingual page:
// Arabic is served with ?lang=ar. ARABIC_DEFAULT stays empty unless a page must default to
// Arabic for a legal or audience reason.
const LEGAL_PAGES = new Set(["/privacy", "/terms"]);
const ARABIC_DEFAULT = new Set();
const publicGetOnly = [
  "/robots.txt", "/sitemap.xml", "/llms.txt", "/v1/services", "/v1/pricing",
  // Crawl policy reserves these standard public documentation paths for the API Discovery workstream.
  "/.well-known/api-catalog", "/openapi.json", "/auth.md",
];
const managedPublicGetOnly = ["/v1/catalog", "/v1/status", "/v1/marketplace"];
const pageTitles = {
  "/": ["Mizan API Gate", "بوابة ميزان للذكاء الاصطناعي"],
  "/docs": ["Mizan API Gate developer documentation", "توثيق المطورين لبوابة ميزان"],
  "/visibility": ["AI visibility from Mizan Consult"],
  "/website-intelligence": ["Website Intelligence from Mizan Consult", "ذكاء المواقع من ميزان كونسلت"],
  "/sovereignty": ["Mizan AI Hub sovereignty and privacy", "سيادة وخصوصية ميزان AI Hub"],
  "/marketplace": ["Mizan Marketplace", "سوق ميزان"],
  "/privacy": ["Mizan Privacy Policy", "سياسة الخصوصية لميزان"],
  "/terms": ["Mizan Terms of Use", "شروط استخدام ميزان"],
};

function pages(managed) {
  return managed ? [...corePages, "/marketplace"] : corePages;
}

function bilingual(path, managed) {
  if (LEGAL_PAGES.has(path)) return true;
  return managed && ["/", "/docs", "/marketplace", "/sovereignty"].includes(path);
}

function defaultLanguage(path) {
  return ARABIC_DEFAULT.has(path) ? "ar" : "en";
}

/** The language actually served for this URL, using each page's default. */
function pageLanguage(path, url, managed) {
  if (!bilingual(path, managed)) return "en";
  const requested = url.searchParams.get("lang");
  return requested && requested !== defaultLanguage(path) && ["ar", "en"].includes(requested)
    ? requested
    : defaultLanguage(path);
}

function canonical(path, language = "en") {
  return CANONICAL_ORIGIN + path + (language === defaultLanguage(path) ? "" : `?lang=${language}`);
}

function references(path, managed) {
  const languages = bilingual(path, managed)
    ? [defaultLanguage(path), defaultLanguage(path) === "ar" ? "en" : "ar"]
    : ["en"];
  return languages.map((lang) => ({ lang, href: canonical(path, lang) }));
}

function wantsMarkdown(accept) {
  let md = 0, existingType = 0;
  for (const item of String(accept ?? "").split(",")) {
    const [type, ...params] = item.trim().toLowerCase().split(";");
    const quality = params.find((value) => value.trim().startsWith("q="));
    const token = quality?.trim().slice(2);
    const q = quality === undefined ? 1 : /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(token) ? Number(token) : 0;
    if (type.trim() === "text/markdown") md = Math.max(md, q);
    if (["text/html", "application/json"].includes(type.trim())) existingType = Math.max(existingType, q);
  }
  return md > 0 && md >= existingType;
}

function robots(managed) {
  // Rather than enumerate private endpoints, deny by default and list only known public resources.
  const allow = pages(managed).flatMap((path) => references(path, managed).map(({ href }) => href.slice(CANONICAL_ORIGIN.length)));
  return [
    "User-agent: *", "Disallow: /", ...[...allow, ...publicGetOnly, ...(managed ? managedPublicGetOnly : [])].map((path) => `Allow: ${path}$`),
    `Content-Signal: ${CONTENT_SIGNALS}`, "",
    ...TRAINING_AGENTS.flatMap((agent) => [`User-agent: ${agent}`, "Disallow: /", ""]),
    `Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`, "",
  ].join("\n");
}

function sitemap(managed) {
  const entries = pages(managed).flatMap((path) => {
    const variants = references(path, managed);
    const links = variants.length > 1 ? variants.map(({ lang, href }) =>
      `<xhtml:link rel="alternate" hreflang="${lang}" href="${href}"/>`).join("") : "";
    return variants.map(({ href }) => `  <url><loc>${href}</loc>${links}</url>`);
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries, "</urlset>", "",
  ].join("\n");
}

function overview(arabic) {
  return arabic ? [
    "ميزان كونسلت بيطوّر منتجات ذكاء اصطناعي للشركات في مصر. كل منتج مستقل:",
    "- [ميزان Voice](https://mizanconsult.com/): الوكيل الصوتي للشركات.",
    "- [Mizan API Gate](https://ai.mizanconsult.com/): واجهة نماذج مُدارة في مرحلة الوصول المبكر.",
    "- ميزان AI Management OS: منتج مستقل لإدارة عمليات الأعمال؛ الصفحة دي ما بتعلنش عن إتاحة تشغيله.",
  ] : [
    "Mizan Consult builds AI products for businesses in Egypt. The products are independent:",
    "- [Mizan Voice](https://mizanconsult.com/): voice agent for businesses.",
    "- [Mizan API Gate](https://ai.mizanconsult.com/): managed model API in early access.",
    "- Mizan AI Management OS: separate business operations product; operational availability is not asserted here.",
  ];
}

function operationalNotes(arabic, managed) {
  return arabic ? [
    "- الاستكشاف العام مش تصريح بالتنفيذ. الكتالوج العام مرجع، ومش دليل إن النموذج متاح لحسابك.",
    "- الطلبات المحمية بتحتاج مفتاح API خاص بحساب مُصرّح له. ابعت المفتاح في هيدر Authorization: Bearer.",
    ...(managed ? ["- راجع [حالة الخدمة](/v1/status) للإتاحة الحالية؛ التنفيذ بيعتمد على التفعيل والصلاحيات والإعداد."] : []),
  ] : [
    "- Public discovery does not authorize execution. The public catalog does not prove that a model is enabled for your account.",
    "- Protected requests require an authorized account API key in the Authorization: Bearer header.",
    ...(managed ? ["- See [current service status](/v1/status); execution is subject to activation, authorization and configuration."] : []),
  ];
}

function markdown(path, arabic, managed) {
  const title = pageTitles[path][arabic ? 1 : 0];
  const docs = `[${arabic ? "توثيق المطورين" : "Developer documentation"}](${canonical("/docs", arabic ? "ar" : "en")})`;
  let body;
  if (path === "/visibility") {
    body = ["Mizan Consult offers an AI-readiness audit for public websites. The audit evaluates what an assistant can discover and read.",
      "Use the [visibility page](https://ai.mizanconsult.com/visibility) to enquire. An audit does not guarantee indexing, recommendations, or an integration."];
  } else if (path === "/marketplace") {
    body = arabic ? ["سوق ميزان بيعرض مهارات وتكاملات. العرض مش تصريح بالاستخدام، وأي تشغيل يعتمد على الإعداد والصلاحيات وحالة التكامل."]
      : ["The Mizan Marketplace describes skills and integrations. Listing is not authorization, and execution depends on configuration, permissions and integration status."];
  } else if (path === "/privacy" || path === "/terms") {
    body = arabic
      ? ["هذه الوثيقة المركزية لكل منتجات ميزان: Mizan Voice وMizan AI Hub وMizan OS.",
        `اقرأ النسخة الكاملة بالعربية: ${canonical(path, "ar")}`,
        `English version: ${canonical(path, "en")}`,
        "تغطي الوثيقة البيانات والاحتفاظ والحذف والحقوق ومزودي الخدمة والنقل الدولي، وتعلن البنود غير المحسومة بدلًا من اختراعها."]
      : ["The central document for all Mizan products: Mizan Voice, Mizan AI Hub and Mizan OS.",
        `Read the full English document: ${canonical(path, "en")}`,
        `النسخة العربية: ${canonical(path, "ar")}`,
        "It covers data, retention, deletion, rights, service providers and international transfers, and marks unresolved items instead of inventing them."];
  } else if (path === "/docs") {
    const smokePath = managed ? "/v1/models" : "/v1/usage";
    body = [
      ...operationalNotes(arabic, managed), "",
      arabic ? "## الاستكشاف العام" : "## Public discovery",
      ...(managed ? ["- [الكتالوج / Model catalog](/v1/catalog)", "- [Marketplace](/v1/marketplace)"] : []),
      "- [Services](/v1/services)", "- [Pricing](/v1/pricing)", "",
      arabic ? "## اختبار مفتاح الحساب" : "## Test an account API key",
      managed
        ? (arabic ? "سجّل دخولك إلى [حساب ميزان](/account)، وبعد التحقق أنشئ مفتاح حساب عبر لوحة المفاتيح إذا كانت الخدمة مفعلة لك."
          : "Sign in to [your Mizan account](/account), verify your account, then issue a key from the keys panel if the service is enabled for you.")
        : (arabic ? "استخدم مفتاح حساب صادر لك بالفعل؛ ما تحطش المفتاح في مستند عام."
          : "Use a key already issued for your account; never put the value in a public document."),
      "", "```sh",
      `curl --fail-with-body -H "Authorization: Bearer $MIZAN_API_KEY" ${CANONICAL_ORIGIN}${smokePath}`,
      "```", "",
      arabic ? "لو مراجع الكتالوج والمصادقة متاحة، هتلاقيها في هيدر Link. ولأمثلة إضافية، اطلب نسخة HTML من الصفحة."
        : "When published, machine-readable catalog and authentication references are discoverable in the Link header. For more examples, request the HTML version of this page.",
    ];
  } else {
    body = [...overview(arabic), "", ...operationalNotes(arabic, managed), "", docs];
  }
  return [`# ${title}`, "", ...body, ""].join("\n");
}

function llms(managed) {
  return [
    "# Mizan Consult", "", "> AI products for businesses in Egypt. The API Gate is in early access.", "",
    ...overview(false), "", ...operationalNotes(false, managed), "", "## Public resources", "",
    `- [Developer documentation (English)](${canonical("/docs")})`,
    ...(managed ? [`- [توثيق المطورين (العربية)](${canonical("/docs", "ar")})`] : []),
    ...(managed ? [`- [Model catalog](${canonical("/v1/catalog")}): discovery, not entitlement.`] : []),
    `- [Service catalog](${canonical("/v1/services")})`,
    `- [Pricing](${canonical("/v1/pricing")})`,
    `- [AI visibility audit](${canonical("/visibility")})`,
    ...(managed ? [`- [Marketplace](${canonical("/marketplace")}): listing is not proof of execution.`] : []),
    `- [Privacy Policy (English)](${canonical("/privacy", "en")}) · [Arabic](${canonical("/privacy", "ar")})`,
    `- [Terms of Use (English)](${canonical("/terms", "en")}) · [Arabic](${canonical("/terms", "ar")})`,
    "",
  ].join("\n");
}

function publicText(request, body, type, cacheControl) {
  return new Response(request.method === "HEAD" ? null : body, {
    headers: { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": cacheControl,
      "Content-Signal": CONTENT_SIGNALS, "X-Content-Type-Options": "nosniff" },
  });
}

export function publicVisibilityResponse(request, url, { managed }) {
  if (!["GET", "HEAD"].includes(request.method)) return null;
  const path = url.pathname;
  if (path === "/robots.txt") return publicText(request, robots(managed), "text/plain", "public, max-age=300");
  if (path === "/sitemap.xml") return publicText(request, sitemap(managed), "application/xml", "public, max-age=300");
  if (path === "/llms.txt") return publicText(request, llms(managed), "text/plain", "public, max-age=300");
  if (!pages(managed).includes(path) || request.headers.has("authorization") ||
      request.headers.has("cookie") || !wantsMarkdown(request.headers.get("accept"))) return null;
  const language = pageLanguage(path, url, managed);
  return publicText(request, markdown(path, language === "ar", managed), "text/markdown", "private, no-store");
}

export function applyPublicVisibilityHeaders(request, url, response, headers, { managed }) {
  const path = url.pathname;
  if (!["GET", "HEAD"].includes(request.method) || response.status !== 200 ||
      !pages(managed).includes(path)) return;
  const existingVary = headers.get("Vary")?.split(",").map((value) => value.trim()) ?? [];
  if (!existingVary.some((value) => ["*", "accept"].includes(value.toLowerCase()))) {
    headers.set("Vary", [...existingVary, "Accept"].join(", "));
  }
  // A shared cache at the edge might not honor Vary: Accept. Never cache any negotiated page variant there.
  headers.set("Cache-Control", "private, no-store");
  if (request.headers.has("authorization") || request.headers.has("cookie")) return;
  headers.set("Content-Signal", CONTENT_SIGNALS);
  if (!/^(text\/html|text\/markdown)(?:;|$)/i.test(headers.get("Content-Type") ?? "")) return;
  const language = pageLanguage(path, url, managed);
  headers.set("Content-Language", language);
  headers.append("Link", `<${canonical(path, language)}>; rel="canonical"`);
  headers.append("Link", `<${CANONICAL_ORIGIN}/.well-known/api-catalog>; rel="api-catalog"`);
  headers.append("Link", `<${CANONICAL_ORIGIN}/openapi.json>; rel="service-desc"; type="application/json"`);
  headers.append("Link", `<${CANONICAL_ORIGIN}/auth.md>; rel="describedby"; type="text/markdown"`);
  if (bilingual(path, managed)) {
    for (const { lang, href } of references(path, managed))
      headers.append("Link", `<${href}>; rel="alternate"; hreflang="${lang}"`);
    headers.append("Link", `<${canonical(path, defaultLanguage(path))}>; rel="alternate"; hreflang="x-default"`);
  }
}
