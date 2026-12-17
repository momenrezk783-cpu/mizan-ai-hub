// The public, product-led landing page for Mizan AI Hub.
//
// Every claim here is backed by the repository: real routes, real provider names, real
// limits. Features still being built are described as the product direction
// (in progress / on the roadmap), never as shipped. The page is a
// self-contained server-rendered document with a small amount of progressive enhancement
// (tabs, menu, copy, live status and catalog); it needs no build step and no dependency.

import { esc, layout } from "./pages.js";

/** Returns a two-argument translator bound to one page language. */
function translator(ar) {
  return (en, arabic) => (ar ? arabic : en);
}

function withLang(path, ar, bilingual = true) {
  if (!ar || !bilingual) return path;
  return path + (path.includes("?") ? "&" : "?") + "lang=ar";
}

/** Legal documents are English-first, so Arabic is the variant that needs a query. */
function legalHref(path, ar) {
  return ar ? path + "?lang=ar" : path;
}

const ACCOUNT = "/account";
const DOCS = "/docs";
const MARKETPLACE = "/marketplace";
const SOVEREIGNTY = "/sovereignty";
const WEBSITE_INTELLIGENCE = "/website-intelligence";
const VISIBILITY = "/visibility";

/* ------------------------------------------------------------------------------- marks */

function mark() {
  return `<svg class="mz-mark" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
  <path d="M18 2.5 33.5 18 18 33.5 2.5 18Z" fill="none" stroke="currentColor" stroke-width="1.4"/>
  <path d="M9 18h18" stroke="currentColor" stroke-width="1.4"/>
  <circle cx="9" cy="18" r="2.1" fill="currentColor"/><circle cx="27" cy="18" r="2.1" fill="currentColor"/><circle cx="18" cy="18" r="1.5" fill="currentColor"/>
</svg>`;
}

function arrow() {
  return `<span class="mz-arrow" aria-hidden="true">→</span>`;
}

/* --------------------------------------------------------------------------- components */

function badge(kind, label) {
  return `<span class="mz-badge ${kind}">${label}</span>`;
}

function head(index, eyebrow, title, lead) {
  // The id is derived from the section number so every aria-labelledby on the page resolves.
  const ids = { "01": "product-title", "02": "capabilities-title", "03": "models-title",
    "04": "cases-title", "05": "developers-title", "06": "trust-title" };
  return `<div class="mz-section-head">
  <div><p class="mz-index">${index} / ${eyebrow}</p><h2 id="${ids[index] ?? ""}">${title}</h2></div>
  <p class="mz-section-lead">${lead}</p>
</div>`;
}

function codeBlock({ method, path, code, ar, label }) {
  const l = translator(ar);
  return `<div class="mz-code" data-copy>
  <div class="mz-code-bar">
    <span class="mz-code-path" dir="ltr">${method ? `<b>${method}</b> ` : ""}${path}</span>
    <button class="mz-copy" type="button" data-copy-button aria-label="${l("Copy code", "انسخ الكود")}">${l("Copy", "نسخ")}</button>
  </div>
  <pre dir="ltr"><code>${esc(code)}</code></pre>
  ${label ? `<p class="mz-code-note">${label}</p>` : ""}
</div>`;
}

/* ---------------------------------------------------------------------------------- nav */

/**
 * One collapsible group of pages in the side menu. `open` groups start expanded
 * (the first group, or any group containing the current page).
 */
function navGroup(label, items, open = false) {
  const links = items.map(([href, text, current]) =>
    `<a href="${href}"${current ? ' aria-current="page"' : ""}>${text}</a>`).join("");
  return `<details class="mz-nav-group"${open ? " open" : ""}><summary>${label}</summary>${links}</details>`;
}

function nav(ar) {
  const l = translator(ar);
  const docs = withLang(DOCS, ar);
  const account = withLang(ACCOUNT, ar);
  return `<header class="mz-nav">
  <div class="mz-wrap mz-nav-inner">
    <a class="mz-brand" href="/${ar ? "?lang=ar" : ""}" aria-label="${l("Mizan AI Hub home", "الصفحة الرئيسية لـ Mizan AI Hub")}">
      ${mark()}
      <span class="mz-brand-text">Mizan <b>AI Hub</b><small>${l("A general-purpose AI platform", "منصة ذكاء اصطناعي عامة")}</small></span>
    </a>
    <button class="mz-menu-toggle" id="menu-toggle" type="button" aria-expanded="false" aria-controls="site-menu" aria-label="${l("Open menu", "افتح القائمة")}">
      <span></span><span></span>
    </button>
    <nav class="mz-menu" id="site-menu" aria-label="${l("Main navigation", "التنقل الرئيسي")}">
      ${navGroup(l("Products", "المنتجات"), [
        ["/" + (ar ? "?lang=ar" : ""), "Mizan AI Hub", true],
        ["/marketplace" + (ar ? "?lang=ar" : ""), "Marketplace"],
        ["/visibility", l("AI visibility", "ظهور الذكاء الاصطناعي")],
        ["/website-intelligence", "Website Intelligence"],
      ], true)}
      ${navGroup(l("Platform", "المنصة"), [
        [docs, l("Docs", "التوثيق")],
        ["/v1/catalog", l("API catalog", "كتالوج الـ API")],
        ["/v1/status", l("Status", "حالة الخدمة")],
        ["/sovereignty", l("Sovereignty", "السيادة")],
      ])}
      ${navGroup(l("Account", "الحساب"), [
        [account, l("Console", "لوحة التحكم")],
        ["/v1/services", l("API services", "خدمات الـ API")],
      ])}
      ${navGroup(l("On this page", "في الصفحة"), [
        ["#product", l("Product", "المنتج")],
        ["#capabilities", l("Capabilities", "القدرات")],
        ["#models", l("Models & integrations", "النماذج والتكاملات")],
        ["#developers", l("Developers", "المطورون")],
      ])}
      <div class="mz-nav-actions">
        <a class="mz-lang" href="?lang=${ar ? "en" : "ar"}" hreflang="${ar ? "en" : "ar"}" lang="${ar ? "en" : "ar"}">${ar ? "EN" : "العربية"}</a>
        <a class="mz-btn ghost small" href="${account}">${l("Sign in", "الدخول")}</a>
        <a class="mz-btn primary small" href="${account}">GET API KEY</a>
      </div>
    </nav>
  </div>
</header>`;
}

/* --------------------------------------------------------------------------------- hero */

function workbench(ar) {
  const l = translator(ar);
  return `<figure class="mz-workbench" aria-label="${l("Illustrative Mizan request path", "مسار طلب توضيحي في ميزان")}">
  <div class="mz-wb-bar">
    <span class="mz-wb-host" dir="ltr">ai.mizanconsult.com</span>
    <span class="mz-wb-method">POST</span>
    <span class="mz-wb-path" dir="ltr">/v1/chat/completions</span>
    <span class="mz-wb-status">200</span>
  </div>
  <div class="mz-wb-body">
    <div class="mz-wb-req">
      <p class="mz-wb-label" id="wb-title">${l("Request", "الطلب")}</p>
      <div class="mz-chips" dir="ltr"><span>model: MODEL_ID</span><span>skill: data-analysis</span><span>tool: text-stats</span></div>
      <p class="mz-prompt">${l("Analyse these customer notes and pull out the three repeated complaints.", "حلّل ملاحظات العملاء دي واستخرج أهم ثلاث شكاوى متكررة.")}</p>
      <pre class="mz-mini" dir="ltr"><code>{
  "<span class="mz-k">mizan_tool_execution</span>": {
    "<span class="mz-k">status</span>": "<span class="mz-s">succeeded</span>",
    "<span class="mz-k">tool_id</span>": "<span class="mz-s">text-stats</span>"
  }
}</code></pre>
    </div>
    <div class="mz-wb-trace">
      <p class="mz-wb-label">${l("Trace", "المسار")}</p>
      <ol class="mz-trace">
        <li><span class="mz-dot" aria-hidden="true"></span><div><b>route</b><small>${l("model and limits resolved", "تحديد النموذج والحدود")}</small></div></li>
        <li><span class="mz-dot" aria-hidden="true"></span><div><b>inference</b><small>${l("one text choice, no streaming", "اختيار نصي واحد، دون بث")}</small></div></li>
        <li><span class="mz-dot" aria-hidden="true"></span><div><b>tool</b><small dir="ltr">text-stats · succeeded</small></div></li>
        <li><span class="mz-dot" aria-hidden="true"></span><div><b>record</b><small>${l("Glass Box metadata + usage", "بيانات Glass Box والاستخدام")}</small></div></li>
      </ol>
    </div>
  </div>
  <figcaption class="mz-wb-foot">${l("Illustrative request path. Field names come from the public API contract; the values are not customer data.", "مسار طلب توضيحي. أسماء الحقول من عقد API العام، والقيم ليست بيانات عملاء.")}</figcaption>
</figure>`;
}

function facts(ar) {
  const l = translator(ar);
  const items = [
    [l("OpenAI-compatible API", "واجهة متوافقة مع OpenAI"), l("Single-choice text chat", "دردشة نصية باختيار واحد")],
    [l("EGP prepaid credits", "رصيد مسبق بالجنيه"), l("Wallet and spending limits", "محفظة وحدود إنفاق")],
    [l("Skills and governed tools", "مهارات وأدوات بضوابط"), l("Grants, caps and receipts", "تصاريح وحدود وإيصالات")],
    [l("Glass Box record", "سجل Glass Box"), l("Metadata, not content", "بيانات وصفية، لا محتوى")],
  ];
  return `<div class="mz-facts"><div class="mz-wrap mz-facts-grid">${items
    .map(([title, sub]) => `<div class="mz-fact"><span class="mz-fact-mark" aria-hidden="true"></span><div><b>${title}</b><small>${sub}</small></div></div>`)
    .join("")}</div></div>`;
}

function hero(ar) {
  const l = translator(ar);
  return `<section class="mz-hero" aria-labelledby="hero-title">
  <div class="mz-wrap mz-hero-inner">
    <div class="mz-hero-copy">
      <p class="mz-kicker">${l("A general-purpose AI platform", "منصة ذكاء اصطناعي عامة")} · ${l("Operated by Mizan", "تعمل من ميزان")}</p>
      <h1 id="hero-title">${l("One platform for models, tools and the work between them.", "منصة واحدة للنماذج والأدوات، والعمل الذي بينها.")}</h1>
      <p class="mz-lead">${l(
        "Mizan AI Hub gives developers, teams and applications one managed API for AI models, reusable skills and connected business tools - with account controls, usage limits and an execution record you can check.",
        "يمنح Mizan AI Hub المطورين والفرق والتطبيقات واجهة مُدارة واحدة للنماذج الذكية والمهارات القابلة لإعادة الاستخدام وأدوات الأعمال المتصلة، مع تحكم في الحساب وحدود للاستخدام وسجل تنفيذ يمكنك مراجعته.",
      )}</p>
      <div class="mz-cta-row">
        <a class="mz-btn primary" href="${withLang(ACCOUNT, ar)}">${l("Create your account", "أنشئ حسابك")}</a>
        <a class="mz-btn ghost" href="${withLang(DOCS, ar)}">${l("Explore the API", "استكشف الواجهة")} ${arrow()}</a>
      </div>
      <div class="mz-hero-meta">
        <span class="mz-status" id="live-status"><span class="mz-status-dot" aria-hidden="true"></span><span id="live-status-text" role="status" aria-live="polite">${l("Checking service status…", "جارٍ التحقق من حالة الخدمة…")}</span></span>
        <span class="mz-sep" aria-hidden="true"></span>
        <span>${l("Account creation needs no card.", "إنشاء الحساب لا يتطلب بطاقة.")}</span>
      </div>
    </div>
    ${workbench(ar)}
  </div>
  ${facts(ar)}
</section>`;
}

/* ------------------------------------------------------------------------ demonstration */

function demo(ar) {
  const l = translator(ar);
  const tabs = [
    {
      id: "ask",
      label: l("Ask", "اطلب"),
      title: l("Start with one request", "ابدأ بطلب واحد"),
      text: l(
        "Send a text message to a model available to your account. The reply is a single choice, without streaming, and usage is measured in tokens.",
        "أرسل رسالة نصية إلى نموذج متاح لحسابك. الرد اختيار واحد دون بث، ويُقاس الاستخدام بالرموز.",
      ),
      badge: badge("early", l("Early access", "وصول مبكر")),
      code: codeBlock({
        method: "POST", path: "/v1/chat/completions", ar,
        code: `curl https://ai.mizanconsult.com/v1/chat/completions \\
  -H "Authorization: Bearer $MIZAN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "MODEL_ID",
    "messages": [
      {"role": "user", "content": "Summarise these notes"}
    ],
    "max_tokens": 256
  }'`,
      }),
      notes: [
        l("Discover account models at GET /v1/models.", "اكتشف نماذج حسابك عبر GET /v1/models."),
        l("Check tokens and estimated charge at GET /v1/usage.", "راجع الرموز والرسوم التقديرية عبر GET /v1/usage."),
      ],
    },
    {
      id: "extend",
      label: l("Extend", "وسّع"),
      title: l("Add a skill, then a tool", "أضف مهارة، ثم أداة"),
      text: l(
        "Skills are reusable instructions installed in your account. Tools are explicit actions with a grant, a cap and a receipt. Both are optional; a chat request works without them.",
        "المهارات تعليمات قابلة لإعادة الاستخدام تُثبَّت في حسابك. الأدوات أفعال صريحة بتصريح وحد وحدود وإيصال. كلاهما اختياري، والطلب النصي يعمل بدونهما.",
      ),
      badge: badge("config", l("Per configuration", "حسب الإعداد")),
      code: codeBlock({
        method: "", path: "/v1/account/* · /v1/tools/call", ar,
        code: `# verified browser session
POST /v1/account/marketplace
{ "skill_id": "code-review" }

POST /v1/account/tools
{ "tool_id": "text-stats" }

# API key
POST /v1/tools/call
{ "tool_id": "text-stats", "arguments": { "text": "..." } }

POST /v1/chat/completions
{
  "model": "MODEL_ID",
  "messages": [{"role": "user", "content": "Review this code"}],
  "mizan_skill": "code-review",
  "mizan_tools": ["text-stats"]
}`,
      }),
      notes: [
        l("Native tools need an enabled compatible model route.", "الأدوات المحلية تحتاج مسار نموذج متوافقًا ومفعّلًا."),
        l("Read the receipt at GET /v1/tools/receipt?receipt_id=...", "راجع الإيصال عبر GET /v1/tools/receipt?receipt_id=..."),
      ],
    },
    {
      id: "connect",
      label: l("Connect", "اربط"),
      title: l("Connect an account you own", "اربط حسابًا تملكه"),
      text: l(
        "Business integrations use OAuth. A connection is not a tool grant: you authorize the account, then grant the specific tool separately.",
        "تكاملات الأعمال تستخدم OAuth. ربط الحساب ليس تصريح أداة: أنت تفوّض الحساب، ثم تمنح الأداة المحددة بشكل منفصل.",
      ),
      badge: badge("config", l("When configured", "عند الإعداد")),
      code: codeBlock({
        method: "", path: "/v1/account/connections", ar,
        code: `# verified browser session
POST /v1/account/connections/connect
{ "app": "gmail" }
# -> redirects to the provider

POST /v1/account/connections/complete
{ "session_uri": "<returned in the callback>" }

GET /v1/account/connections
POST /v1/account/connections/revoke
{ "id": "<connected account id>" }`,
      }),
      notes: [
        l("Configured apps: Gmail, Google Sheets, Google Drive, GitHub, Telegram and Zoho CRM.", "التطبيقات القابلة للإعداد: Gmail وGoogle Sheets وGoogle Drive وGitHub وTelegram وZoho CRM."),
        l("External tools also need a live key and a daily cap.", "الأدوات الخارجية تحتاج أيضًا مفتاحًا حيًا وحدًا يوميًا."),
      ],
    },
    {
      id: "scan",
      label: l("Scan", "افحص"),
      title: l("Read a website the way an agent does", "اقرأ موقعًا كما يقرأه الوكيل"),
      text: l(
        "Website Intelligence scans a public site over HTTP and returns findings, artifacts and evidence. Browser verification is on the roadmap.",
        "يفحص ذكاء المواقع موقعًا عامًا عبر HTTP ويعيد النتائج والملفات والأدلة. التحقق بالمتصفح في خطة الإطلاق.",
      ),
      badge: badge("limited", l("Limited", "محدود")),
      code: codeBlock({
        method: "", path: "/v1/account/website-intelligence", ar,
        code: `# verified browser session
POST /v1/account/website-intelligence
{ "url": "https://example.com" }
# -> 201 { "id": "wsi_...", "readiness": { ... } }

GET /v1/account/website-intelligence/wsi_...
# -> scan, findings, artifacts, evidence`,
      }),
      notes: [
        l("Only a public HTTP target is scanned.", "يُفحص هدف HTTP عام فقط."),
        l("Results are stored for your tenant and can be reviewed later.", "تُحفظ النتائج لمنشأتك ويمكن مراجعتها لاحقًا."),
      ],
    },
  ];

  const tabButtons = tabs.map((tab, index) => `<button class="mz-tab" role="tab" type="button" id="demo-tab-${tab.id}" aria-controls="demo-panel-${tab.id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-tab="${tab.id}">
    <span class="mz-tab-index">0${index + 1}</span>${tab.label}
  </button>`).join("");

  const panels = tabs.map((tab, index) => `<section class="mz-panel" role="tabpanel" id="demo-panel-${tab.id}" aria-labelledby="demo-tab-${tab.id}" data-panel="${tab.id}" ${index === 0 ? "" : "hidden"}>
    <div class="mz-panel-copy">
      ${tab.badge}
      <h3>${tab.title}</h3>
      <p>${tab.text}</p>
      <ul class="mz-check-list">${tab.notes.map((note) => `<li>${note}</li>`).join("")}</ul>
    </div>
    <div class="mz-panel-code">${tab.code}</div>
  </section>`).join("");

  return `<section class="mz-section" id="product" aria-labelledby="product-title">
  <div class="mz-wrap">
    ${head("01", l("THE WORKBENCH", "مسار العمل"), l("From request to receipt, in one path", "من الطلب إلى الإيصال، في مسار واحد"), l("Four real workflows: a model request, a skill with a tool, an OAuth connection and a website scan. Each panel uses the endpoints in this repository.", "أربعة مسارات حقيقية: طلب نموذج، ومهارة مع أداة، وربط OAuth، وفحص موقع. كل لوحة تستخدم نقاط النهاية الموجودة في هذا المستودع."))}
    <div class="mz-demo" data-tabs>
      <div class="mz-tabs" role="tablist" aria-label="${l("Product demonstrations", "عروض المنتج")}">${tabButtons}</div>
      ${panels}
    </div>
  </div>
</section>`;
}

/* -------------------------------------------------------------------------- capabilities */

function capabilities(ar) {
  const l = translator(ar);
  const caps = [
    {
      title: l("Managed model API", "واجهة نماذج مُدارة"),
      text: l("OpenAI-compatible text chat, model discovery and token usage through one key.", "دردشة نصية متوافقة مع OpenAI، واكتشاف النماذج، وقياس الرموز عبر مفتاح واحد."),
      kind: "early", label: l("Early access", "وصول مبكر"),
    },
    {
      title: l("Public model catalog", "كتالوج نماذج عام"),
      text: l("OpenRouter metadata with indicative EGP quotes. A listing is not an entitlement.", "بيانات OpenRouter مع أسعار إرشادية بالجنيه. الإدراج ليس صلاحية استخدام."),
      kind: "live", label: l("Available", "متاح"),
    },
    {
      title: l("Reusable skills", "مهارات قابلة لإعادة الاستخدام"),
      text: l("Four instruction-only skills: business writing, code review, data analysis and research synthesis.", "أربع مهارات تعليمات فقط: الكتابة للأعمال، ومراجعة الكود، وتحليل البيانات، وتلخيص الأبحاث."),
      kind: "live", label: l("Available", "متاح"),
    },
    {
      title: l("Governed tools", "أدوات بضوابط"),
      text: l("Native text statistics and JSON formatting; Gmail profile through a connected account. Grants, caps and receipts apply.", "إحصاءات النص وتنسيق JSON محليًا؛ وملف Gmail عبر حساب متصل. تنطبق التصاريح والحدود والإيصالات."),
      kind: "config", label: l("Per configuration", "حسب الإعداد"),
    },
    {
      title: l("Business integrations", "تكاملات أعمال"),
      text: l("Gmail, Sheets, Drive, GitHub, Telegram and Zoho CRM through Composio when configured; Zoho Books, Billing and Mail through the Zoho MCP integration.", "Gmail وSheets وDrive وGitHub وTelegram وZoho CRM عبر Composio عند الإعداد؛ وZoho Books وBilling وMail عبر تكامل Zoho MCP."),
      kind: "config", label: l("When configured", "عند الإعداد"),
    },
    {
      title: l("Account, keys and wallet", "الحساب والمفاتيح والمحفظة"),
      text: l("Google sign-in, tenant memberships, live and test keys, prepaid EGP credits, a monthly spending limit and Zoho invoices.", "دخول Google، وعضويات المنشآت، ومفاتيح حية وتجريبية، ورصيد مسبق بالجنيه، وسقف إنفاق شهري، وفواتير Zoho."),
      kind: "live", label: l("Available", "متاح"),
    },
    {
      title: l("Website Intelligence", "ذكاء المواقع"),
      text: l("HTTP scans of a public site for AI-agent readiness, with findings, artifacts and evidence; browser verification is landing next.", "فحص HTTP لموقع عام لقياس جاهزيته للوكلاء، مع النتائج والملفات والأدلة؛ والتحقق بالمتصفح بيتم استكماله."),
      kind: "limited", label: l("Limited", "محدود"),
    },
    {
      title: l("Glass Box", "Glass Box"),
      text: l("An allowlisted, tenant-visible record of who authorized what, with metadata and evidence hashes - not prompts or tool payloads.", "سجل مرئي للمنشأة ومحدد بقائمة مسموحة: من أذن بماذا، مع بيانات وصفية وتجزئات أدلة، لا المطالبات أو حمولات الأدوات."),
      kind: "live", label: l("Available", "متاح"),
    },
    {
      title: l("MCP gateway", "بوابة MCP"),
      text: l("A governed MCP entry point for tools and integrations, with the same tenant isolation, grants and receipts as the API.", "نقطة دخول MCP منضبطة للأدوات والتكاملات، بنفس عزل المنشآت والتصاريح والإيصالات بتاعة الـ API."),
      kind: "early", label: l("Early access", "وصول مبكر"),
    },
    {
      title: l("Free models", "نماذج مجانية"),
      text: l("A zero-cost gateway for OpenRouter free models, kept separate from paid balances, with per-user and per-tenant daily quotas. A catalog of free providers is discovered and refreshed daily.", "بوابة بدون تكلفة لنماذج OpenRouter المجانية، منفصلة عن الأرصدة المدفوعة، بحصص يومية للمستخدم والمنشأة. وكتالوج المزودين المجانيين بيتكتشف ويتحدث يوميًا."),
      kind: "live", label: l("Available", "متاح"),
    },
  ];

  // The product direction. These are being built, not sold as done.
  const roadmap = [
    [l("Managed MCP gateway", "بوابة MCP مُدارة"), l("Governed MCP entry point for tools and integrations.", "نقطة دخول MCP منضبطة للأدوات والتكاملات."), "soon"],
    [l("Streaming and richer chat options", "البث وخيارات دردشة أوسع"), l("Streaming replies, multiple choices and OpenAI-style tools are next on the API roadmap.", "ردود بالبث، وخيارات متعددة، وأدوات بنمط OpenAI هي الخطوة الجاية في خطة الـ API."), "soon"],
    [l("BYOC, customer-managed keys, customer-hosted", "BYOC ومفاتيح العميل والاستضافة لدى العميل"), l("Enterprise deployment options in the roadmap.", "خيارات نشر مؤسسية في خطة الإطلاق."), "soon"],
    [l("Automated account deletion or export", "حذف أو تصدير الحساب تلقائيًا"), l("Self-service export and deletion are planned; requests work through support today.", "التصدير والحذف الذاتي مخططين؛ والطلبات بتتم عبر الدعم حاليًا."), "soon"],
    [l("Browser verification in Website Intelligence", "التحقق بالمتصفح في ذكاء المواقع"), l("On the roadmap, after the HTTP scanner.", "في خطة الإطلاق، بعد فاحص HTTP."), "soon"],
    [l("Per-operator admin roles", "أدوار إدارية لكل مشغل"), l("Granular operator roles are planned.", "أدوار إدارية مفصلة في الخطة."), "soon"],
  ];

  return `<section class="mz-section" id="capabilities" aria-labelledby="capabilities-title">
  <div class="mz-wrap">
    ${head("02", l("CAPABILITIES", "القدرات"), l("What the Hub actually does", "ما يفعله الـ Hub فعليًا"), l("The platform we are building: what is live today and what is landing next.", "المنصة اللي بنبنيها: اللي شغال النهاردة واللي جاي بعده."))}
    <div class="mz-caps">
      ${caps.map((cap, index) => `<article class="mz-cap">
        <div class="mz-cap-top"><span class="mz-cap-index">${String(index + 1).padStart(2, "0")}</span>${badge(cap.kind, cap.label)}</div>
        <h3>${cap.title}</h3><p>${cap.text}</p>
      </article>`).join("")}
    </div>
    <div class="mz-boundaries">
      <div class="mz-boundaries-head"><h3>${l("Landing next", "الجاي في الطريق")}</h3><p>${l("In active development now.", "قيد التنفيذ حاليًا.")}</p></div>
      <ul>${roadmap.map(([name, text, kind]) => `<li>${badge(kind, l("In progress", "قيد التنفيذ"))}<div><b>${name}</b><span>${text}</span></div></li>`).join("")}</ul>
    </div>
  </div>
</section>`;
}

/* ------------------------------------------------------------------------------ models */

function models(ar) {
  const l = translator(ar);
  const models = [
    [l("Cloudflare Workers AI", "Cloudflare Workers AI"), l("Supported inference route", "مسار استدلال مدعوم")],
    [l("OpenRouter and upstream providers", "OpenRouter ومزودو النماذج المتصلون"), l("When configured", "عند الإعداد")],
    [l("Free Models", "النماذج المجانية"), l("Provider-dependent, quota-limited", "حسب المزود، بحصص محدودة")],
  ];
  const tools = [
    [l("Skills", "المهارات"), l("4 instruction-only", "٤ تعليمات فقط")],
    [l("Native tools", "أدوات محلية"), l("text-stats · json-format", "text-stats · json-format")],
    [l("Connected tool", "أداة متصلة"), l("Gmail profile", "ملف Gmail")],
    [l("Composio apps", "تطبيقات Composio"), l("Gmail · Sheets · Drive · GitHub · Telegram · Zoho CRM", "Gmail · Sheets · Drive · GitHub · Telegram · Zoho CRM")],
    [l("Zoho MCP", "Zoho MCP"), l("Books · Billing · Mail", "Books · Billing · Mail")],
  ];
  const surfaces = [
    [l("API", "الواجهة"), "/v1/services"],
    [l("Account", "الحساب"), "/account"],
    [l("Marketplace", "السوق"), "/marketplace"],
    [l("Website Intelligence", "ذكاء المواقع"), "/website-intelligence"],
    [l("Sovereignty", "السيادة"), "/sovereignty"],
  ];

  return `<section class="mz-section" id="models" aria-labelledby="models-title">
  <div class="mz-wrap">
    ${head("03", l("MODELS, TOOLS & INTEGRATIONS", "النماذج والأدوات والتكاملات"), l("Mizan at the center. Resources around it.", "ميزان في المركز. الموارد حوله."), l("Mizan is the product. Models, tools and integrations are resources it connects and governs. A name in this diagram means an implemented interface, not universal availability.", "ميزان هو المنتج. النماذج والأدوات والتكاملات موارد يوصّلها ويحكمها. الاسم في المخطط يعني واجهة منفذة، لا إتاحة للجميع."))}
    <div class="mz-arch">
      <div class="mz-arch-col">
        <p class="mz-arch-label">${l("MODELS", "النماذج")}</p>
        ${models.map(([name, note]) => `<div class="mz-node"><b>${name}</b><small>${note}</small></div>`).join("")}
      </div>
      <div class="mz-arch-center">
        <div class="mz-hub">
          ${mark()}
          <b>Mizan AI Hub</b>
          <small>${l("identity · entitlements · metering · receipts", "الهوية · الاستحقاقات · القياس · الإيصالات")}</small>
        </div>
      </div>
      <div class="mz-arch-col">
        <p class="mz-arch-label">${l("TOOLS & INTEGRATIONS", "الأدوات والتكاملات")}</p>
        ${tools.map(([name, note]) => `<div class="mz-node"><b>${name}</b><small>${note}</small></div>`).join("")}
      </div>
    </div>
    <div class="mz-surfaces">
      <p class="mz-arch-label">${l("SURFACES", "الواجهات")}</p>
      <div class="mz-surface-row">${surfaces.map(([name, path]) => `<a class="mz-surface" href="${path.startsWith("/v1") ? path : withLang(path, ar)}"><span>${name}</span><small dir="ltr">${path}</small></a>`).join("")}</div>
    </div>
    <div class="mz-models-note">
      <p>${l("Commercial layer: EGP payments through Paymob or XPay; invoices through Zoho where configured.", "الطبقة التجارية: مدفوعات بالجنيه عبر Paymob أو XPay؛ وفواتير عبر Zoho عند الإعداد.")}</p>
      <p>${l("Free-model availability is not guaranteed: the registry and each provider's limits change.", "إتاحة النماذج المجانية ليست مضمونة: السجل وحدود كل مزود تتغير.")}</p>
    </div>
    <div class="mz-live-catalog">
      <div class="mz-live-head"><span class="mz-live-dot" aria-hidden="true"></span><span>${l("LIVE FROM THE PUBLIC CATALOG", "مباشر من الكتالوج العام")}</span></div>
      <p class="mz-live-count" id="catalog-count">${l("Public model catalog", "الكتالوج العام للنماذج")}</p>
      <ul class="mz-live-list" id="catalog-list"></ul>
      <a class="mz-live-link" href="/v1/catalog" dir="ltr">/v1/catalog</a>
    </div>
  </div>
</section>`;
}

/* ---------------------------------------------------------------------------- use cases */

function useCases(ar) {
  const l = translator(ar);
  const cases = [
    {
      audience: l("Developers", "المطورون"),
      title: l("Build on one interface", "ابنِ على واجهة واحدة"),
      text: l("Discover the models available to your account, send OpenAI-compatible requests and watch usage without switching providers.", "اكتشف النماذج المتاحة لحسابك، وأرسل طلبات متوافقة مع OpenAI، وراقب الاستخدام دون التنقل بين المزودين."),
      paths: ["/v1/models", "/v1/chat/completions", "/v1/usage"],
      size: "wide",
    },
    {
      audience: l("Teams", "الفرق"),
      title: l("One account, explicit limits", "حساب واحد وحدود واضحة"),
      text: l("Memberships and roles, a key per environment, a monthly spending limit and receipts the team can review.", "عضويات وأدوار، ومفتاح لكل بيئة، وسقف إنفاق شهري، وإيصالات يمكن للفريق مراجعتها."),
      paths: ["/account", "/v1/keys", "/v1/account/glassbox"],
      size: "wide",
    },
    {
      audience: l("Businesses", "المنشآت"),
      title: l("Intelligence inside your tools", "ذكاء داخل أدواتك"),
      text: l("Connect business services when configured, and handle requests and support in one place.", "اربط خدمات الأعمال عند الإعداد، وأدر الطلبات والدعم من مكان واحد."),
      paths: ["/marketplace", "/v1/account/connections"],
      size: "narrow",
    },
    {
      audience: l("Website owners", "أصحاب المواقع"),
      title: l("Know how agents see you", "اعرف كيف يراك الوكيل"),
      text: l("Scan a public site and get findings and evidence you can review.", "افحص موقعًا عامًا واحصل على نتائج وأدلة قابلة للمراجعة."),
      paths: ["/website-intelligence"],
      size: "narrow",
    },
    {
      audience: l("Individuals", "الأفراد"),
      title: l("Start with free models", "ابدأ بالنماذج المجانية"),
      text: l("Try free models with daily quotas when available, then move to prepaid credits.", "جرّب النماذج المجانية بحصص يومية عند إتاحتها، ثم انتقل إلى الرصيد المدفوع."),
      paths: ["/v1/free/models", "/v1/free/quota"],
      size: "narrow",
    },
  ];

  return `<section class="mz-section" id="use-cases" aria-labelledby="cases-title">
  <div class="mz-wrap">
    ${head("04", l("USE CASES", "الاستخدامات"), l("One platform, several starting points", "منصة واحدة، ونقاط بداية متعددة"), l("These are audiences and concrete flows, not tiers. Availability still depends on your account, configuration and the service status.", "هذه جماهير ومسارات محددة، وليست باقات. تظل الإتاحة معتمدة على حسابك والإعداد وحالة الخدمة."))}
    <div class="mz-cases">
      ${cases.map((entry, index) => `<article class="mz-case ${entry.size === "wide" ? "wide" : ""}">
        <div class="mz-case-top"><span class="mz-case-index">${String(index + 1).padStart(2, "0")}</span><span class="mz-case-audience">${entry.audience}</span></div>
        <h3>${entry.title}</h3><p>${entry.text}</p>
        <ul class="mz-path-list" dir="ltr">${entry.paths.map((path) => `<li>${path}</li>`).join("")}</ul>
      </article>`).join("")}
    </div>
  </div>
</section>`;
}

/* ---------------------------------------------------------------------------- developer */

function developers(ar) {
  const l = translator(ar);
  const curl = `curl https://ai.mizanconsult.com/v1/chat/completions \\
  -H "Authorization: Bearer $MIZAN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "MODEL_ID",
    "messages": [{"role": "user", "content": "Hello"}],
    "max_tokens": 128
  }'`;
  const python = `import os
from openai import OpenAI

client = OpenAI(
    base_url="https://ai.mizanconsult.com/v1",
    api_key=os.environ["MIZAN_API_KEY"],
)
print(client.chat.completions.create(
    model="MODEL_ID",
    messages=[{"role": "user", "content": "Hello"}],
    max_tokens=128,
).choices[0].message.content)`;
  const javascript = `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://ai.mizanconsult.com/v1",
  apiKey: process.env.MIZAN_API_KEY,
});
const result = await client.chat.completions.create({
  model: "MODEL_ID",
  messages: [{ role: "user", content: "Hello" }],
  max_tokens: 128,
});
console.log(result.choices[0].message.content);`;

  const snippets = [
    { id: "curl", label: "cURL", code: curl },
    { id: "python", label: "Python", code: python },
    { id: "javascript", label: "JavaScript", code: javascript },
  ];

  const endpoints = [
    ["GET", "/v1/models", l("Models on your account", "النماذج المتاحة لحسابك")],
    ["POST", "/v1/chat/completions", l("Text chat", "الدردشة النصية")],
    ["POST", "/v1/ai/chat/completions", l("Original chat path", "المسار الأصلي")],
    ["GET", "/v1/usage", l("Tokens and estimate", "الرموز والتقدير")],
    ["GET", "/v1/pricing", l("Plans and prices", "الباقات والأسعار")],
    ["GET", "/v1/catalog", l("Public model catalog", "الكتالوج العام للنماذج")],
    ["GET", "/openapi.json", l("OpenAPI contract", "عقد OpenAPI")],
  ];

  return `<section class="mz-section" id="developers" aria-labelledby="developers-title">
  <div class="mz-wrap">
    ${head("05", l("DEVELOPER EXPERIENCE", "تجربة المطور"), l("An API you know. Limits you can see.", "واجهة تعرفها. وحدود تراها."), l("OpenAI-compatible text chat over HTTPS, a bearer key, and a documented error shape with a request id. No SDK is required.", "دردشة نصية متوافقة مع OpenAI عبر HTTPS، ومفتاح Bearer، وشكل خطأ موثق مع معرف طلب. لا يلزم SDK خاص."))}
    <div class="mz-dev">
      <div class="mz-dev-copy">
        <p class="mz-dev-line"><b>${l("Base URL", "عنوان الأساس")}</b> <code dir="ltr">https://ai.mizanconsult.com/v1</code></p>
        <p class="mz-dev-line"><b>${l("Authentication", "المصادقة")}</b> <code dir="ltr">Authorization: Bearer mzk_...</code></p>
        <ul class="mz-endpoints">${endpoints.map(([method, path, note]) => `<li><span class="mz-method">${method}</span><code dir="ltr">${path}</code><span class="mz-endpoint-note">${note}</span></li>`).join("")}</ul>
        <p class="mz-fine">${l("Keys are created and revoked from a verified browser session at /account. The full key is shown once.", "تُنشأ المفاتيح وتُلغى من جلسة متصفح موثقة على /account. يُعرض المفتاح الكامل مرة واحدة.")}</p>
      </div>
      <div class="mz-dev-code">
        <div class="mz-code-tabs" data-tabs>
          <div class="mz-tabs compact" role="tablist" aria-label="${l("Code examples", "أمثلة الكود")}">
            ${snippets.map((snippet, index) => `<button class="mz-tab" role="tab" type="button" id="code-tab-${snippet.id}" aria-controls="code-panel-${snippet.id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}" data-tab="${snippet.id}">${snippet.label}</button>`).join("")}
          </div>
          ${snippets.map((snippet, index) => `<div class="mz-code-panel" role="tabpanel" id="code-panel-${snippet.id}" aria-labelledby="code-tab-${snippet.id}" data-panel="${snippet.id}" ${index === 0 ? "" : "hidden"}>
            ${codeBlock({ method: "", path: snippet.id === "curl" ? "/v1/chat/completions" : "OpenAI-compatible client", code: snippet.code, ar })}
          </div>`).join("")}
        </div>
        <div class="mz-error">
          <p class="mz-wb-label">${l("Error shape", "شكل الخطأ")}</p>
          <pre dir="ltr"><code>{
  "<span class="mz-k">error</span>": {
    "<span class="mz-k">code</span>": "<span class="mz-s">invalid_key</span>",
    "<span class="mz-k">message</span>": "<span class="mz-s">The API key is not valid.</span>",
    "<span class="mz-k">request_id</span>": "<span class="mz-s">6f1c…</span>"
  }
}</code></pre>
        </div>
      </div>
    </div>
  </div>
</section>`;
}

/* -------------------------------------------------------------------------------- trust */

function trust(ar) {
  const l = translator(ar);
  const rows = [
    [l("Tenant isolation from a verified key or session", "عزل المنشآت من مفتاح أو جلسة موثقة"), l("Implemented", "منفذ"), "live"],
    [l("Prompts, tool arguments and results stored", "حفظ المطالبات ووسائط الأدوات ونتائجها"), l("No: processed in memory", "لا: تُعالج في الذاكرة"), "live"],
    [l("Support tickets, leads, scans, billing records", "تذاكر الدعم والطلبات والفحوص وسجلات الفوترة"), l("Yes, stored and disclosed", "نعم، تُحفظ وتُعلن"), "config"],
    [l("Signed DPA and subprocessor list", "اتفاق معالجة بيانات موقّع وقائمة معالجين فرعيين"), l("Not yet", "ليس بعد"), "gated"],
    [l("ISO 27001, SOC 2 or similar certification", "شهادة ISO 27001 أو SOC 2 أو ما يشبهها"), l("None claimed", "لا ندعي أيًا منها"), "gated"],
    [l("Zero-access or air-gapped operation", "تشغيل بلا وصول أو معزول تمامًا"), l("Not claimed", "لا ندعيه"), "gated"],
  ];

  return `<section class="mz-section" id="trust" aria-labelledby="trust-title">
  <div class="mz-wrap">
    ${head("06", l("TRUST & ACCOUNTABILITY", "الثقة والمساءلة"), l("Accountability you can see, not just claim", "مساءلة تُرى، لا تُدّعى فقط"), l("The principle is AI Freedom, Customer Control, Verifiable Accountability.", "المبدأ هو حرية الذكاء الاصطناعي، وتحكم العميل، ومساءلة قابلة للتحقق."))}
    <div class="mz-trust">
      <article class="mz-trust-card">
        <span class="mz-trust-num">01</span>
        <h3>${l("Access is granted, not assumed", "الوصول يُمنح، لا يُفترض")}</h3>
        <p>${l("Tenant identity comes from a verified key or session, never from request input. Tool grants are per tenant and version-pinned. External tools also need a live key, a daily cap and an owned, active connection.", "هوية المنشأة تأتي من مفتاح أو جلسة موثقة، لا من مدخلات الطلب. تصاريح الأدوات لكل منشأة وبإصدار محدد. الأدوات الخارجية تحتاج أيضًا مفتاحًا حيًا وحدًا يوميًا واتصالًا مملوكًا ونشطًا.")}</p>
      </article>
      <article class="mz-trust-card">
        <span class="mz-trust-num">02</span>
        <h3>${l("Glass Box: accountability without content", "Glass Box: مساءلة بلا محتوى")}</h3>
        <p>${l("Glass Box records allowlisted metadata: actor type and reference, tool, provider, scope, status, timestamps, resource units and an evidence hash. It stores no prompts, messages or tool payloads. Customers can create scoped, expiring, revocable support grants.", "يسجل Glass Box بيانات وصفية بقائمة مسموحة: نوع الفاعل ومرجعه، والأداة، والمزود، والنطاق، والحالة، والتوقيتات، ووحدات الموارد، وتجزئة الدليل. لا يحفظ المطالبات أو الرسائل أو حمولات الأدوات. يمكن للعملاء إنشاء تصاريح دعم محددة النطاق وتنتهي ويمكن إلغاؤها.")}</p>
      </article>
      <article class="mz-trust-card">
        <span class="mz-trust-num">03</span>
        <h3>${l("What we do not claim", "ما لا ندعيه")}</h3>
        <p>${l("No zero-access or air-gapped promise, and no certification is claimed. Provider backups and logs follow provider retention.", "لا وعد بوصول صفري أو عزل تام، ولا ندعي أي شهادة. النسخ الاحتياطية والسجلات لدى المزودين تتبع سياساتهم.")}</p>
      </article>
    </div>
    <div class="mz-trust-table">
      <div class="mz-trust-table-head"><span>${l("Claim", "الادعاء")}</span><span>${l("State", "الحالة")}</span></div>
      ${rows.map(([claim, state, kind]) => `<div class="mz-trust-row"><span>${claim}</span>${badge(kind, state)}</div>`).join("")}
    </div>
    <p class="mz-trust-links"><a href="${withLang(SOVEREIGNTY, ar)}">${l("Sovereignty and deployment", "السيادة والتشغيل")}</a> · <a href="${legalHref("/privacy", ar)}">${l("Privacy Policy", "سياسة الخصوصية")}</a> · <a href="${legalHref("/terms", ar)}">${l("Terms of Use", "شروط الاستخدام")}</a></p>
  </div>
</section>`;
}

/* ----------------------------------------------------------------------------- final CTA */

function finalCta(ar) {
  const l = translator(ar);
  return `<section class="mz-final" aria-labelledby="final-title">
  <div class="mz-wrap mz-final-inner">
    <p class="mz-kicker">${l("Start small. Add what you need.", "ابدأ صغيرًا. أضف ما تحتاجه.")}</p>
    <h2 id="final-title">${l("One key. One account. The rest is your choice.", "مفتاح واحد. حساب واحد. والباقي اختيارك.")}</h2>
    <p>${l("Create an account, read the documentation, or explore the public catalog before you commit to anything.", "أنشئ حسابًا، أو اقرأ التوثيق، أو استكشف الكتالوج العام قبل أن تلتزم بأي شيء.")}</p>
    <div class="mz-cta-row">
      <a class="mz-btn primary" href="${withLang(ACCOUNT, ar)}">${l("Create your account", "أنشئ حسابك")}</a>
      <a class="mz-btn ghost" href="${withLang(DOCS, ar)}">${l("Read the docs", "اقرأ التوثيق")}</a>
    </div>
    <p class="mz-fine">${l("Prices are in EGP and are shown in your account before an order. AI Hub is currently in early access.", "الأسعار بالجنيه المصري وتظهر في حسابك قبل الطلب. AI Hub حاليًا في مرحلة الوصول المبكر.")}</p>
  </div>
</section>`;
}

/* ------------------------------------------------------------------------------- footer */

function footer(ar) {
  const l = translator(ar);
  const cols = [
    {
      title: l("Product", "المنتج"),
      links: [
        [l("AI Hub", "AI Hub"), ar ? "/?lang=ar" : "/"],
        [l("Marketplace", "السوق"), withLang(MARKETPLACE, ar)],
        [l("Website Intelligence", "ذكاء المواقع"), withLang(WEBSITE_INTELLIGENCE, ar)],
        [l("AI visibility", "ظهور الذكاء الاصطناعي"), VISIBILITY],
        [l("Account", "الحساب"), withLang(ACCOUNT, ar)],
      ],
    },
    {
      title: l("Developers", "المطورون"),
      links: [
        [l("Documentation", "التوثيق"), withLang(DOCS, ar)],
        ["OpenAPI", "/openapi.json"],
        [l("API catalog", "كتالوج API"), "/.well-known/api-catalog"],
        [l("Access instructions", "تعليمات الوصول"), "/auth.md"],
        [l("Service status", "حالة الخدمة"), "/v1/status"],
      ],
    },
    {
      title: l("Mizan", "ميزان"),
      links: [
        [l("Sovereignty", "السيادة"), withLang(SOVEREIGNTY, ar)],
        [l("Privacy Policy", "سياسة الخصوصية"), legalHref("/privacy", ar)],
        [l("Terms of Use", "شروط الاستخدام"), legalHref("/terms", ar)],
        [l("Mizan Voice", "Mizan Voice"), "https://www.mizanconsult.com/"],
      ],
    },
  ];

  return `<footer class="mz-footer">
  <div class="mz-wrap">
    <div class="mz-footer-top">
      <div class="mz-footer-brand">
        <a class="mz-brand" href="/${ar ? "?lang=ar" : ""}">${mark()}<span class="mz-brand-text">Mizan <b>AI Hub</b></span></a>
        <p>${l("A general-purpose AI platform for models, tools and connected business systems.", "منصة ذكاء اصطناعي عامة للنماذج والأدوات وأنظمة الأعمال المتصلة.")}</p>
        <a class="mz-lang" href="?lang=${ar ? "en" : "ar"}" hreflang="${ar ? "en" : "ar"}" lang="${ar ? "en" : "ar"}">${ar ? "English" : "العربية"}</a>
      </div>
      <div class="mz-footer-cols">
        ${cols.map((col) => `<div><p class="mz-footer-title">${col.title}</p><ul>${col.links.map(([label, href]) => `<li><a href="${href}">${label}</a></li>`).join("")}</ul></div>`).join("")}
        <div><p class="mz-footer-title">${l("Contact", "التواصل")}</p><ul>
          <li><a href="mailto:info@mizanconsult.com">info@mizanconsult.com</a></li>
          <li><a href="tel:+201282166096" dir="ltr">+20 128 216 6096</a></li>
          <li><span>${l("Alexandria, Egypt", "الإسكندرية، مصر")}</span></li>
        </ul></div>
      </div>
    </div>
    <div class="mz-footer-bottom">
      <span>© ${new Date().getUTCFullYear()} Mizan Consult</span>
      <span>${l("Mizan, under establishment", "مؤسسة ميزان (تحت التأسيس)")}</span>
      <span>${l("Built for Arabic and English.", "مبنية للعربية والإنجليزية.")}</span>
    </div>
  </div>
</footer>`;
}

/* ---------------------------------------------------------------------------------- CSS */

function landingStyles() {
  return `
body { background: #f3f0e7; }
/* Light editorial palette, scoped to the landing page. The rest of the site keeps the
   shared theme in pages.js; Mizan Voice uses the same warm paper family. */
.mz {
  --bg: #f3f0e7; --surface: #faf8f2; --surface-2: #ece8dc; --surface-3: #e2ddcf;
  --line: #d9d3c4; --line-strong: #b8b09c;
  --ink: #141719; --muted: #4e554f; --faint: #626961;
  --accent: #1f3bd8; --accent-soft: rgba(31,59,216,.09);
  --signal: #0f7a5c; --signal-soft: rgba(15,122,92,.09);
  --danger: #a33b2f; --warn: #8a5a12;
  --code-bg: #111514; --code-line: #27302c; --code-ink: #e8ece6;
  --code-key: #9db8ff; --code-str: #8fd8b9;
  --r-sm: 4px; --r-md: 8px; --r-lg: 14px;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  --shadow: 0 24px 60px rgba(40,33,20,.14);
  background: var(--bg); color: var(--ink); min-height: 100vh;
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans Arabic", Tahoma, sans-serif;
  overflow-x: clip;
}
html[lang="en"] .mz h1, html[lang="en"] .mz h2 {
  font-family: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif;
  font-weight: 600;
}
.mz *, .mz *::before, .mz *::after { box-sizing: border-box; }
.mz a { color: inherit; text-decoration: none; }
.mz a:hover { text-decoration: none; }
.mz p { margin: 0; color: var(--muted); }
.mz h1, .mz h2, .mz h3, .mz b { color: var(--ink); }
.mz h1, .mz h2, .mz h3 { margin: 0; font-weight: 640; }
.mz section { padding: 0; border: 0; }
.mz footer { padding: 0; border: 0; color: inherit; font-size: inherit; }
.mz ul, .mz ol { margin: 0; padding: 0; }
.mz pre { margin: 0; padding: 0; border: 0; background: none; overflow-x: auto; }
.mz code { font-family: var(--mono); }
.mz button { font: inherit; color: inherit; }
.mz :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.mz-wrap { width: min(1180px, calc(100% - 48px)); margin-inline: auto; }
.mz-skip { position: absolute; inset-inline-start: 12px; top: -60px; z-index: 100; background: var(--accent); color: #fdfcf8; padding: 10px 14px; border-radius: var(--r-sm); font-weight: 700; }
.mz-skip:focus { top: 12px; }
.mz-mark { width: 30px; height: 30px; color: var(--accent); flex: none; }
html[lang="ar"] .mz h1, html[lang="ar"] .mz h2, html[lang="ar"] .mz h3 { letter-spacing: 0; }
.mz-arrow { display: inline-block; transition: transform .18s ease; }
html[lang="ar"] .mz-arrow { transform: scaleX(-1); }
a:hover .mz-arrow { transform: translateX(3px); }
html[lang="ar"] a:hover .mz-arrow { transform: scaleX(-1) translateX(3px); }

/* navigation */
.mz-nav { position: sticky; top: 0; z-index: 60; background: rgba(243,240,231,.9); backdrop-filter: blur(14px); border-bottom: 1px solid var(--line); }
.mz-nav-inner { display: flex; align-items: center; gap: 26px; min-height: 72px; }
.mz-brand { display: inline-flex; align-items: center; gap: 12px; }
.mz-brand-text { font-size: 18px; font-weight: 600; letter-spacing: -.02em; line-height: 1.05; }
.mz-brand-text b { font-weight: 700; color: var(--accent); }
.mz-brand-text small { display: block; font-size: 10px; color: var(--faint); letter-spacing: .06em; text-transform: uppercase; margin-top: 4px; font-weight: 500; }
html[lang="ar"] .mz-brand-text { letter-spacing: 0; }
html[lang="ar"] .mz-brand-text small { letter-spacing: 0; text-transform: none; }
.mz-menu { display: flex; align-items: center; gap: 26px; flex: 1; }
.mz-nav-group { font-size: 14px; }
.mz-nav-group summary { cursor: pointer; list-style: none; color: var(--muted); display: inline-flex; align-items: center; gap: 6px; }
.mz-nav-group summary::-webkit-details-marker { display: none; }
.mz-nav-group summary::after { content: "▾"; font-size: 10px; transition: transform .15s ease; }
.mz-nav-group[open] summary::after { transform: rotate(180deg); }
.mz-nav-group summary:hover { color: var(--ink); }
.mz-nav-group a { display: block; padding: 6px 0 6px 14px; color: var(--ink); }
[dir="rtl"] .mz-nav-group a { padding: 6px 14px 6px 0; }
.mz-nav-group a[aria-current="page"] { color: var(--gold, var(--ink)); font-weight: 600; }
.mz-nav-links { display: flex; gap: 22px; margin-inline-start: auto; font-size: 14px; }
.mz-nav-links a { color: var(--muted); transition: color .15s ease; }
.mz-nav-links a:hover { color: var(--ink); }
.mz-nav-actions { display: flex; align-items: center; gap: 10px; }
.mz-lang { font-family: var(--mono); font-size: 11px; letter-spacing: .08em; color: var(--faint); border: 1px solid var(--line); padding: 6px 8px; border-radius: var(--r-sm); }
.mz-lang:hover { color: var(--accent); border-color: var(--accent); }
.mz-menu-toggle { display: none; margin-inline-start: auto; width: 42px; height: 42px; border: 1px solid var(--line); border-radius: var(--r-sm); background: transparent; cursor: pointer; padding: 0; place-content: center; gap: 5px; }
.mz-menu-toggle span { display: block; width: 18px; height: 1px; background: var(--ink); margin: 3px auto; transition: transform .2s ease; }
.mz-menu-toggle[aria-expanded="true"] span:first-child { transform: translateY(4px) rotate(45deg); }
.mz-menu-toggle[aria-expanded="true"] span:last-child { transform: translateY(-4px) rotate(-45deg); }

/* buttons */
.mz-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 46px; padding: 0 20px; border-radius: var(--r-sm); border: 1px solid var(--line-strong); background: transparent; color: var(--ink); font-size: 14px; font-weight: 600; cursor: pointer; transition: background .15s ease, border-color .15s ease, color .15s ease, transform .15s ease; }
.mz-btn:hover { border-color: var(--accent); color: var(--accent); }
.mz-btn.primary { background: var(--accent); border-color: var(--accent); color: #fdfcf8; }
.mz-btn.primary:hover { background: #2c49e6; border-color: #2c49e6; color: #fdfcf8; transform: translateY(-1px); }
.mz-btn.small { min-height: 36px; padding: 0 12px; font-size: 13px; }
.mz-cta-row { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }

/* type */
.mz-kicker { display: flex; align-items: center; gap: 10px; font-family: var(--mono); font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: var(--accent); }
.mz-kicker::before { content: ""; width: 26px; height: 1px; background: var(--accent); flex: none; }
html[lang="ar"] .mz-kicker { letter-spacing: 0; text-transform: none; font-family: inherit; }
.mz-lead { font-size: clamp(16px, 1.6vw, 18px); line-height: 1.7; max-width: 58ch; }
.mz-fine { font-size: 12px; color: var(--faint); line-height: 1.6; }
.mz-sep { width: 1px; height: 14px; background: var(--line-strong); }

/* hero */
.mz-hero { position: relative; border-bottom: 1px solid var(--line); overflow: hidden; }
.mz-hero::before { content: ""; position: absolute; inset: 0; background-image: radial-gradient(circle at 1px 1px, rgba(20,23,25,.10) 1px, transparent 0); background-size: 28px 28px; -webkit-mask-image: linear-gradient(to bottom, #000, transparent 72%); mask-image: linear-gradient(to bottom, #000, transparent 72%); pointer-events: none; }
.mz-hero::after { content: ""; position: absolute; width: 680px; height: 680px; inset-inline-end: -240px; top: -320px; background: radial-gradient(circle, rgba(31,59,216,.10), transparent 62%); pointer-events: none; }
.mz-hero-inner { position: relative; z-index: 1; display: grid; grid-template-columns: minmax(0, 1.02fr) minmax(0, .98fr); gap: 56px; align-items: center; padding: 84px 0 46px; }
.mz-hero h1 { font-size: clamp(38px, 5.4vw, 68px); line-height: 1.03; letter-spacing: -.04em; margin: 18px 0 22px; max-width: 16ch; }
html[lang="ar"] .mz-hero h1 { line-height: 1.22; max-width: 18ch; font-size: clamp(32px, 4.8vw, 58px); }
.mz-hero-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 22px; font-size: 12px; color: var(--faint); }
.mz-status { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); }
.mz-status-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--signal); box-shadow: 0 0 0 4px var(--signal-soft); flex: none; }
.mz-status.unknown .mz-status-dot { background: var(--faint); box-shadow: none; }

/* workbench */
.mz-workbench { border: 1px solid var(--line-strong); border-radius: var(--r-lg); background: linear-gradient(180deg, var(--surface-2), var(--surface)); box-shadow: var(--shadow); overflow: hidden; }
.mz-wb-bar { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--line); font-family: var(--mono); font-size: 10px; color: var(--muted); white-space: nowrap; overflow: hidden; }
.mz-wb-host { color: var(--faint); }
.mz-wb-method { color: var(--signal); }
.mz-wb-path { color: var(--ink); overflow: hidden; text-overflow: ellipsis; }
.mz-wb-status { margin-inline-start: auto; color: var(--signal); border: 1px solid rgba(15,122,92,.3); padding: 2px 6px; border-radius: 2px; }
.mz-wb-body { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr); }
.mz-wb-req { padding: 18px; border-inline-end: 1px solid var(--line); }
.mz-wb-trace { padding: 18px; }
.mz-wb-label { font-family: var(--mono); font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--faint); margin: 0 0 12px; }
html[lang="ar"] .mz-wb-label { letter-spacing: 0; }
.mz-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.mz-chips span { font-family: var(--mono); font-size: 9px; color: var(--accent); border: 1px solid rgba(31,59,216,.22); background: var(--accent-soft); padding: 3px 6px; border-radius: 2px; }
.mz-prompt { font-size: 13px; line-height: 1.55; color: var(--ink); border-inline-start: 2px solid var(--line-strong); padding-inline-start: 10px; margin: 0 0 14px; }
.mz-mini { background: var(--code-bg); border: 1px solid var(--code-line); border-radius: var(--r-sm); padding: 12px; font-size: 10.5px; line-height: 1.6; color: var(--code-ink); }
.mz-k { color: var(--code-key); }
.mz-s { color: var(--code-str); }
.mz-trace { list-style: none; display: grid; gap: 16px; }
.mz-trace li { display: grid; grid-template-columns: 13px 1fr; gap: 10px; position: relative; }
.mz-trace li::before { content: ""; position: absolute; inset-inline-start: 5px; top: 16px; bottom: -16px; width: 1px; background: var(--line); }
.mz-trace li:last-child::before { display: none; }
.mz-trace .mz-dot { width: 11px; height: 11px; border-radius: 50%; border: 1px solid var(--signal); background: var(--signal-soft); margin-top: 3px; }
.mz-trace b { display: block; font-family: var(--mono); font-size: 11px; font-weight: 600; }
.mz-trace small { display: block; color: var(--faint); font-size: 11px; line-height: 1.4; }
.mz-wb-foot { padding: 10px 14px; border-top: 1px solid var(--line); font-size: 10px; color: var(--faint); line-height: 1.5; }

/* facts */
.mz-facts { border-top: 1px solid var(--line); }
.mz-facts-grid { display: grid; grid-template-columns: repeat(4, 1fr); }
.mz-fact { display: flex; align-items: center; gap: 10px; padding: 18px 0; border-inline-start: 1px solid var(--line); padding-inline-start: 18px; }
.mz-fact:first-child { border-inline-start: 0; padding-inline-start: 0; }
.mz-fact-mark { width: 7px; height: 7px; border: 1px solid var(--accent); transform: rotate(45deg); flex: none; }
.mz-fact b { display: block; font-size: 12px; font-weight: 600; }
.mz-fact small { display: block; color: var(--faint); font-size: 11px; }

/* sections */
.mz-section { padding: 92px 0; border-bottom: 1px solid var(--line); scroll-margin-top: 80px; }
.mz-section-head { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, .9fr); gap: 40px; align-items: end; margin-bottom: 42px; }
.mz-index { font-family: var(--mono); font-size: 11px; letter-spacing: .12em; color: var(--accent); margin: 0 0 12px; text-transform: uppercase; }
html[lang="ar"] .mz-index { letter-spacing: 0; }
.mz-section h2 { font-size: clamp(28px, 3.8vw, 46px); line-height: 1.06; letter-spacing: -.035em; max-width: 18ch; }
html[lang="ar"] .mz-section h2 { line-height: 1.24; max-width: 22ch; font-size: clamp(26px, 3.4vw, 40px); }
.mz-section-lead { font-size: 15px; line-height: 1.7; max-width: 48ch; }

/* badges */
.mz-badge { display: inline-flex; align-items: center; gap: 6px; font-family: var(--mono); font-size: 9px; letter-spacing: .08em; text-transform: uppercase; padding: 4px 7px; border-radius: 2px; border: 1px solid var(--line-strong); color: var(--muted); white-space: nowrap; }
html[lang="ar"] .mz-badge { letter-spacing: 0; text-transform: none; font-family: inherit; font-size: 10px; }
.mz-badge.live { color: var(--signal); border-color: rgba(15,122,92,.3); background: var(--signal-soft); }
.mz-badge.early, .mz-badge.config, .mz-badge.soon { color: var(--accent); border-color: rgba(31,59,216,.25); background: var(--accent-soft); }
.mz-badge.limited { color: #7a5310; border-color: rgba(138,90,18,.25); background: rgba(138,90,18,.05); }
.mz-badge.planned { color: var(--faint); }
.mz-badge.gated { color: var(--danger); border-color: rgba(163,59,47,.25); background: rgba(163,59,47,.06); }

/* demo */
.mz-demo { border: 1px solid var(--line); border-radius: var(--r-lg); background: var(--surface); overflow: hidden; }
.mz-tabs { display: flex; gap: 2px; padding: 6px; border-bottom: 1px solid var(--line); overflow-x: auto; }
.mz-tabs.compact { border: 1px solid var(--line); border-radius: var(--r-sm) var(--r-sm) 0 0; }
.mz-tab { border: 0; background: transparent; color: var(--muted); padding: 10px 14px; border-radius: 3px; cursor: pointer; white-space: nowrap; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 8px; }
.mz-tab:hover { color: var(--ink); background: rgba(20,23,25,.04); }
.mz-tab[aria-selected="true"] { color: var(--ink); background: var(--surface-2); box-shadow: inset 0 -1px 0 var(--accent); }
.mz-tab-index { font-family: var(--mono); font-size: 9px; color: var(--accent); }
.mz-panel { display: grid; grid-template-columns: minmax(0, .9fr) minmax(0, 1.1fr); }
.mz-panel[hidden] { display: none; }
.mz-panel-copy { padding: 28px; border-inline-end: 1px solid var(--line); }
.mz-panel-copy h3 { font-size: 20px; margin: 14px 0 10px; letter-spacing: -.02em; }
.mz-panel-copy p { font-size: 14px; line-height: 1.7; }
.mz-panel-code { padding: 28px; background: var(--surface-2); min-width: 0; }
.mz-check-list { list-style: none; margin: 18px 0 0; display: grid; gap: 10px; }
.mz-check-list li { position: relative; padding-inline-start: 18px; font-size: 12px; color: var(--muted); line-height: 1.55; }
.mz-check-list li::before { content: ""; position: absolute; inset-inline-start: 0; top: 7px; width: 6px; height: 6px; border: 1px solid var(--signal); transform: rotate(45deg); }

/* code */
.mz-code { border: 1px solid var(--code-line); border-radius: var(--r-sm); background: var(--code-bg); overflow: hidden; }
.mz-code-bar { display: flex; align-items: center; gap: 12px; padding: 9px 12px; border-bottom: 1px solid var(--code-line); font-family: var(--mono); font-size: 10px; color: #9aa79f; }
.mz-code-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mz-code-path b { color: var(--code-str); font-weight: 600; }
.mz-copy { margin-inline-start: auto; border: 1px solid #35413a; background: transparent; color: #b7c2ba; border-radius: 2px; padding: 3px 7px; font-family: var(--mono); font-size: 9px; cursor: pointer; }
.mz-copy:hover { color: var(--code-key); border-color: var(--code-key); }
.mz-code pre { padding: 14px; font-size: 11.5px; line-height: 1.7; color: var(--code-ink); }
.mz-code-note { padding: 0 12px 12px; font-size: 11px; color: #9aa79f; }
.mz-code-tabs .mz-code { border-radius: 0 0 var(--r-sm) var(--r-sm); border-top: 0; }

/* capabilities */
.mz-caps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1px; background: var(--line); border: 1px solid var(--line); border-radius: var(--r-lg); overflow: hidden; }
.mz-cap { background: var(--surface); padding: 26px; min-height: 210px; display: flex; flex-direction: column; gap: 14px; transition: background .18s ease; }
.mz-cap:hover { background: var(--surface-2); }
.mz-cap-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.mz-cap-index { font-family: var(--mono); font-size: 10px; color: var(--faint); }
.mz-cap h3 { font-size: 17px; letter-spacing: -.015em; }
.mz-cap p { font-size: 13px; line-height: 1.65; }
.mz-boundaries { margin-top: 26px; border: 1px solid var(--line); border-radius: var(--r-lg); padding: 26px; display: grid; grid-template-columns: minmax(0, .7fr) minmax(0, 1.3fr); gap: 30px; background: linear-gradient(180deg, rgba(163,59,47,.04), transparent); }
.mz-boundaries-head h3 { font-size: 16px; margin-bottom: 8px; }
.mz-boundaries-head p { font-size: 13px; line-height: 1.6; }
.mz-boundaries ul { list-style: none; display: grid; gap: 12px; }
.mz-boundaries li { display: grid; grid-template-columns: auto 1fr; gap: 12px; align-items: start; }
.mz-boundaries li b { display: block; font-size: 13px; margin-bottom: 3px; }
.mz-boundaries li span { font-size: 12px; color: var(--faint); line-height: 1.5; }

/* architecture */
.mz-arch { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 36px; align-items: center; }
.mz-arch-col { display: grid; gap: 8px; min-width: 0; }
.mz-arch-label { font-family: var(--mono); font-size: 10px; letter-spacing: .12em; color: var(--accent); margin: 0 0 4px; }
html[lang="ar"] .mz-arch-label { letter-spacing: 0; }
.mz-node { border: 1px solid var(--line); background: var(--surface); border-radius: var(--r-sm); padding: 11px 13px; display: grid; gap: 3px; transition: border-color .15s ease; }
.mz-node:hover { border-color: var(--line-strong); }
.mz-node b { font-size: 12px; font-weight: 600; }
.mz-node small { font-size: 10px; color: var(--faint); line-height: 1.4; }
.mz-arch-center { position: relative; display: grid; place-items: center; }
.mz-arch-center::before, .mz-arch-center::after { content: ""; position: absolute; top: 50%; width: 36px; height: 1px; background: var(--line-strong); }
.mz-arch-center::before { inset-inline-end: 100%; }
.mz-arch-center::after { inset-inline-start: 100%; }
.mz-hub { width: 230px; padding: 24px 20px; border: 1px solid var(--line-strong); background: var(--surface-2); position: relative; text-align: center; display: grid; justify-items: center; gap: 8px; box-shadow: var(--shadow); }
.mz-hub::before { content: ""; position: absolute; inset: 7px; border: 1px solid rgba(31,59,216,.18); pointer-events: none; }
.mz-hub .mz-mark { width: 34px; height: 34px; }
.mz-hub b { font-size: 15px; letter-spacing: -.02em; }
.mz-hub small { font-size: 10px; color: var(--faint); line-height: 1.5; }
.mz-surfaces { margin-top: 34px; padding-top: 24px; border-top: 1px solid var(--line); }
.mz-surface-row { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }
.mz-surface { border: 1px solid var(--line); background: var(--surface); padding: 12px; display: flex; justify-content: space-between; align-items: center; gap: 8px; border-radius: var(--r-sm); font-size: 12px; }
.mz-surface:hover { border-color: var(--accent); }
.mz-surface small { font-family: var(--mono); font-size: 9px; color: var(--faint); }
.mz-models-note { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; }
.mz-models-note p { font-size: 12px; line-height: 1.6; color: var(--faint); border-inline-start: 1px solid var(--line-strong); padding-inline-start: 12px; }
.mz-live-catalog { margin-top: 22px; border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface); padding: 18px 20px; display: grid; grid-template-columns: auto 1fr auto; gap: 8px 18px; align-items: center; }
.mz-live-head { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; font-family: var(--mono); font-size: 9px; letter-spacing: .1em; color: var(--faint); }
html[lang="ar"] .mz-live-head { letter-spacing: 0; font-family: inherit; font-size: 10px; }
.mz-live-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--signal); box-shadow: 0 0 0 3px var(--signal-soft); flex: none; }
.mz-live-count { font-size: 13px; font-weight: 600; color: var(--ink); }
.mz-live-list { list-style: none; display: flex; flex-wrap: wrap; gap: 6px; }
.mz-live-list:empty { display: none; }
.mz-live-list li { font-family: var(--mono); font-size: 9px; color: var(--muted); border: 1px solid var(--line); padding: 3px 6px; border-radius: 2px; }
.mz-live-link { font-family: var(--mono); font-size: 10px; color: var(--accent); }

/* use cases */
.mz-cases { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 14px; }
.mz-case { grid-column: span 2; border: 1px solid var(--line); background: var(--surface); padding: 24px; border-radius: var(--r-md); display: flex; flex-direction: column; gap: 12px; transition: border-color .18s ease, transform .18s ease, background .18s ease; }
.mz-case:hover { border-color: var(--line-strong); background: var(--surface-2); transform: translateY(-2px); }
.mz-case.wide { grid-column: span 3; }
.mz-case-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.mz-case-index { font-family: var(--mono); font-size: 10px; color: var(--accent); }
.mz-case-audience { font-family: var(--mono); font-size: 9px; text-transform: uppercase; letter-spacing: .1em; color: var(--faint); }
html[lang="ar"] .mz-case-audience { letter-spacing: 0; text-transform: none; font-family: inherit; font-size: 11px; }
.mz-case h3 { font-size: 19px; letter-spacing: -.02em; }
.mz-case p { font-size: 13px; line-height: 1.65; }
.mz-path-list { list-style: none; display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; }
.mz-path-list li { font-family: var(--mono); font-size: 9px; color: var(--muted); border: 1px solid var(--line); padding: 3px 6px; border-radius: 2px; }

/* developer */
.mz-dev { display: grid; grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr); gap: 44px; align-items: start; }
.mz-dev-line { font-size: 13px; margin-bottom: 12px; display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; }
.mz-dev-line b { font-size: 12px; }
.mz-dev-line code { color: var(--accent); font-size: 12px; word-break: break-all; }
.mz-endpoints { list-style: none; border-top: 1px solid var(--line); margin-top: 18px; }
.mz-endpoints li { display: grid; grid-template-columns: 44px minmax(0, auto) 1fr; gap: 10px; align-items: baseline; padding: 9px 0; border-bottom: 1px solid var(--line); }
.mz-method { font-family: var(--mono); font-size: 9px; color: var(--signal); }
.mz-endpoints code { font-size: 11px; color: var(--ink); }
.mz-endpoint-note { font-size: 11px; color: var(--faint); text-align: end; }
.mz-dev-code { min-width: 0; }
.mz-error { margin-top: 18px; border: 1px solid var(--code-line); background: var(--code-bg); padding: 14px; border-radius: var(--r-sm); }
.mz-error .mz-wb-label { color: #9aa79f; }
.mz-error pre { font-size: 11px; line-height: 1.6; color: var(--code-ink); }

/* trust */
.mz-trust { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.mz-trust-card { border: 1px solid var(--line); background: var(--surface); padding: 26px; border-radius: var(--r-md); }
.mz-trust-num { font-family: var(--mono); font-size: 10px; color: var(--accent); }
.mz-trust-card h3 { font-size: 17px; margin: 12px 0 10px; letter-spacing: -.015em; }
.mz-trust-card p { font-size: 13px; line-height: 1.7; }
.mz-trust-table { margin-top: 26px; border: 1px solid var(--line); border-radius: var(--r-md); overflow: hidden; }
.mz-trust-table-head, .mz-trust-row { display: grid; grid-template-columns: 1fr auto; gap: 18px; align-items: center; padding: 12px 16px; }
.mz-trust-table-head { background: var(--surface-2); font-family: var(--mono); font-size: 9px; letter-spacing: .1em; text-transform: uppercase; color: var(--faint); }
html[lang="ar"] .mz-trust-table-head { letter-spacing: 0; text-transform: none; }
.mz-trust-row { border-top: 1px solid var(--line); font-size: 13px; color: var(--muted); background: var(--surface); }
.mz-trust-links { margin-top: 20px; font-size: 13px; }
.mz-trust-links a { color: var(--accent); }

/* final */
.mz-final { position: relative; padding: 100px 0; border-bottom: 1px solid var(--line); overflow: hidden; background: var(--surface-2); }
.mz-final::before { content: ""; position: absolute; width: 520px; height: 520px; left: 50%; top: -260px; transform: translateX(-50%); background: radial-gradient(circle, rgba(31,59,216,.10), transparent 65%); pointer-events: none; }
.mz-final-inner { position: relative; text-align: center; display: grid; justify-items: center; }
.mz-final h2 { font-size: clamp(32px, 5vw, 58px); line-height: 1.08; letter-spacing: -.04em; max-width: 20ch; margin: 18px 0 16px; }
html[lang="ar"] .mz-final h2 { line-height: 1.25; letter-spacing: 0; max-width: 24ch; }
.mz-final > .mz-wrap > p { max-width: 52ch; }
.mz-final .mz-cta-row { justify-content: center; }
.mz-final .mz-fine { margin-top: 18px; }

/* footer */
.mz-footer {
  --ink: #f2f0e8; --muted: #aab1aa; --faint: #848c84;
  --line: #2a332e; --line-strong: #3b463f;
  --accent: #93a4ff; --accent-soft: rgba(147,164,255,.12);
  --signal: #8fd8b9; --signal-soft: rgba(143,216,185,.12);
  --surface: #151a18; --surface-2: #1a211e;
  padding: 54px 0 28px; background: #111514;
}
.mz-footer-top { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); gap: 44px; padding-bottom: 36px; border-bottom: 1px solid var(--line); }
.mz-footer-brand p { font-size: 13px; line-height: 1.6; margin: 14px 0 16px; max-width: 34ch; }
.mz-footer-cols { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 24px; }
.mz-footer-title { font-family: var(--mono); font-size: 9px; letter-spacing: .12em; text-transform: uppercase; color: var(--faint); margin: 0 0 12px; }
html[lang="ar"] .mz-footer-title { letter-spacing: 0; text-transform: none; font-family: inherit; font-size: 11px; }
.mz-footer ul { list-style: none; display: grid; gap: 8px; }
.mz-footer li { font-size: 12px; color: var(--muted); }
.mz-footer li a:hover { color: var(--accent); }
.mz-footer-bottom { display: flex; flex-wrap: wrap; gap: 18px; justify-content: space-between; padding-top: 20px; font-size: 10px; color: var(--faint); font-family: var(--mono); }
html[lang="ar"] .mz-footer-bottom { font-family: inherit; font-size: 11px; }

/* responsive */
@media (max-width: 1080px) {
  .mz-hero-inner { gap: 36px; }
  .mz-nav-links { gap: 16px; }
  .mz-arch { grid-template-columns: 1fr; gap: 18px; }
  .mz-arch-center { order: -1; }
  .mz-arch-center::before, .mz-arch-center::after { display: none; }
  .mz-hub { width: 100%; max-width: 420px; }
  .mz-surface-row { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 900px) {
  .mz-hero-inner { grid-template-columns: 1fr; padding-top: 64px; }
  .mz-hero h1 { max-width: 20ch; }
  .mz-workbench { max-width: 640px; }
  .mz-facts-grid { grid-template-columns: 1fr 1fr; }
  .mz-fact:nth-child(3) { border-inline-start: 0; padding-inline-start: 0; }
  .mz-section-head { grid-template-columns: 1fr; gap: 18px; }
  .mz-section h2 { max-width: 24ch; }
  .mz-caps { grid-template-columns: 1fr 1fr; }
  .mz-panel { grid-template-columns: 1fr; }
  .mz-panel-copy { border-inline-end: 0; border-bottom: 1px solid var(--line); }
  .mz-boundaries { grid-template-columns: 1fr; }
  .mz-cases { grid-template-columns: 1fr 1fr; }
  .mz-case, .mz-case.wide { grid-column: span 1; }
  .mz-dev { grid-template-columns: 1fr; gap: 32px; }
  .mz-trust { grid-template-columns: 1fr; }
  .mz-models-note { grid-template-columns: 1fr; }
  .mz-live-catalog { grid-template-columns: 1fr; }
  .mz-footer-top { grid-template-columns: 1fr; }
  .mz-footer-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  .mz-menu { display: none; position: absolute; inset-inline: 0; top: 72px; background: var(--bg); border-bottom: 1px solid var(--line); padding: 18px 24px 24px; flex-direction: column; align-items: stretch; gap: 18px; box-shadow: 0 20px 40px rgba(40,33,20,.18); }
  .mz-menu.open { display: flex; }
  .mz-menu-toggle { display: grid; }
  .mz-nav-links { flex-direction: column; gap: 14px; margin: 0; font-size: 15px; }
  .mz-nav-group { font-size: 15px; }
  .mz-nav-group a { padding-block: 8px; }
  .mz-nav-actions { flex-wrap: wrap; }
  .mz-nav-actions .mz-btn { flex: 1; }
  .mz-nav-inner { position: relative; min-height: 64px; }
  .mz-menu { top: 64px; }
  .mz-wb-body { grid-template-columns: 1fr; }
  .mz-wb-req { border-inline-end: 0; border-bottom: 1px solid var(--line); }
  .mz-section { padding: 68px 0; }
  .mz-wrap { width: min(100% - 32px, 1180px); }
  .mz-hero-inner { padding-top: 52px; }
  .mz-hero-meta { font-size: 11px; }
  .mz-caps { grid-template-columns: 1fr; }
  .mz-cap { min-height: 0; }
  .mz-cases { grid-template-columns: 1fr; }
  .mz-surface-row { grid-template-columns: 1fr 1fr; }
  .mz-trust-table-head, .mz-trust-row { grid-template-columns: 1fr; gap: 6px; }
  .mz-trust-row .mz-badge { justify-self: start; }
  .mz-footer-cols { grid-template-columns: 1fr 1fr; }
  .mz-facts-grid { grid-template-columns: 1fr; }
  .mz-fact { border-inline-start: 0; padding-inline-start: 0; border-top: 1px solid var(--line); }
  .mz-fact:first-child { border-top: 0; }
  .mz-endpoints li { grid-template-columns: 40px 1fr; }
  .mz-endpoint-note { grid-column: 2; text-align: start; }
}
@media (max-width: 480px) {
  .mz-brand-text { font-size: 16px; }
  .mz-hero h1 { font-size: 34px; }
  .mz-cta-row .mz-btn { width: 100%; }
  .mz-footer-cols { grid-template-columns: 1fr; }
  .mz-footer-bottom { flex-direction: column; gap: 6px; }
  .mz-panel-copy, .mz-panel-code { padding: 20px; }
  .mz-boundaries { padding: 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .mz *, .mz *::before, .mz *::after { transition: none !important; animation: none !important; }
}
`;
}

/* ---------------------------------------------------------------------------------- JS */

function landingScript(ar) {
  const l = translator(ar);
  const labels = {
    live: l("Inference available", "الاستدلال متاح"),
    early: l("Early access", "وصول مبكر"),
    pending: l("Service status pending", "الخدمة بانتظار التفعيل"),
    unknown: l("Status unavailable - see /v1/status", "الحالة غير متاحة الآن - راجع /v1/status"),
    checkout: l("Checkout", "الدفع"),
    available: l("available", "متاح"),
    notAvailable: l("not available", "غير متاح"),
    copy: l("Copy", "نسخ"),
    copied: l("Copied", "تم النسخ"),
    models: l("models in the public catalog", "نموذجًا في الكتالوج العام"),
    noModels: l("Public catalog unavailable right now", "الكتالوج العام غير متاح الآن"),
    locale: ar ? "ar-EG" : "en-EG",
  };
  return `
const LABELS = ${JSON.stringify(labels)};
const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const toggle = document.getElementById('menu-toggle');
const menu = document.getElementById('site-menu');
if (toggle && menu) {
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    menu.classList.toggle('open', !open);
  });
  menu.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', 'false');
    menu.classList.remove('open');
  }));
}

for (const group of document.querySelectorAll('[data-tabs]')) {
  const tabs = Array.from(group.querySelectorAll('[data-tab]'));
  const panels = Array.from(group.querySelectorAll('[data-panel]'));
  const select = (id, focus) => {
    for (const tab of tabs) {
      const on = tab.dataset.tab === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    }
    for (const panel of panels) panel.hidden = panel.dataset.panel !== id;
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(tab.dataset.tab, false));
    tab.addEventListener('keydown', (event) => {
      const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : event.key === 'ArrowRight' ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
      select(tabs[next].dataset.tab, true);
    });
  });
}

for (const button of document.querySelectorAll('[data-copy-button]')) {
  button.addEventListener('click', async () => {
    const code = button.closest('[data-copy]')?.querySelector('code');
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.innerText);
      const original = button.textContent;
      button.textContent = LABELS.copied;
      setTimeout(() => { button.textContent = original; }, 1600);
    } catch (_) { /* Clipboard unavailable; the code stays selectable. */ }
  });
}

const status = document.getElementById('live-status');
const statusText = document.getElementById('live-status-text');
if (status && statusText) {
  fetch('/v1/status', { headers: { accept: 'application/json' } })
    .then((response) => response.ok ? response.json() : Promise.reject(new Error('status')))
    .then((data) => {
      const inference = data.inference === 'available';
      statusText.textContent = inference ? LABELS.live : data.mode ? LABELS.early : LABELS.pending;
      status.title = LABELS.checkout + ': ' + (data.checkout === 'available' ? LABELS.available : LABELS.notAvailable);
    })
    .catch(() => {
      status.classList.add('unknown');
      statusText.textContent = LABELS.unknown;
    });
}

const catalogCount = document.getElementById('catalog-count');
const catalogList = document.getElementById('catalog-list');
if (catalogCount && catalogList) {
  fetch('/v1/catalog', { headers: { accept: 'application/json' } })
    .then((response) => response.ok ? response.json() : Promise.reject(new Error('catalog')))
    .then((data) => {
      const models = Array.isArray(data.models) ? data.models : [];
      catalogCount.textContent = new Intl.NumberFormat(LABELS.locale).format(models.length) + ' ' + LABELS.models;
      catalogList.replaceChildren(...models.slice(0, 4).map((model) => {
        const item = document.createElement('li');
        item.textContent = String(model.name || model.id || '').slice(0, 60);
        return item;
      }));
    })
    .catch(() => { catalogCount.textContent = LABELS.noModels; });
}
`;
}

/* -------------------------------------------------------------------------------- page */

export function landingPage({ ar = false, baseUrl = "" }) {
  const l = translator(ar);
  const body = `<div class="mz">
  <a class="mz-skip" href="#main">${l("Skip to content", "تجاوز إلى المحتوى")}</a>
  ${nav(ar)}
  <main id="main">
    ${hero(ar)}
    ${demo(ar)}
    ${capabilities(ar)}
    ${models(ar)}
    ${useCases(ar)}
    ${developers(ar)}
    ${trust(ar)}
    ${finalCta(ar)}
  </main>
  ${footer(ar)}
</div>`;

  return layout({
    title: l("Mizan AI Hub - models, tools and integrations in one AI platform", "Mizan AI Hub - منصة ذكاء اصطناعي واحدة للنماذج والأدوات والتكاملات"),
    description: l(
      "Mizan AI Hub is a general-purpose AI platform: an OpenAI-compatible model API, reusable skills, governed tools, business integrations, EGP credits and Glass Box execution records.",
      "Mizan AI Hub منصة ذكاء اصطناعي عامة: واجهة نماذج متوافقة مع OpenAI، ومهارات قابلة لإعادة الاستخدام، وأدوات بضوابط، وتكاملات أعمال، ورصيد بالجنيه، وسجلات تنفيذ Glass Box.",
    ),
    body,
    script: landingScript(ar),
    baseUrl,
    language: ar ? "ar" : "en",
    commercial: true,
    header: false,
    footer: false,
    extraStyles: landingStyles(),
  });
}
