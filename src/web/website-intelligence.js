// Website Intelligence page: submit a site, watch a scan, read the readiness dashboard,
// findings with evidence, artifacts and the Glass Box evidence trail.
//
// Reuses the Hub's layout and design tokens (src/web/pages.js). Bilingual with RTL through the
// shared layout. No third-party script: the whole page is server-rendered HTML plus one inline
// script that talks only to this origin.

import { esc, layout } from "./pages.js";

export function websiteIntelligencePage({ baseUrl = "", ar = false } = {}) {
  const l = (en, arabic) => (ar ? arabic : en);
  const words = {
    scan: l("Scan", "افحص"), signin: l("Sign in to run a scan.", "سجّل الدخول لبدء الفحص."),
    running: l("Scanning… this can take up to a minute.", "جارٍ الفحص… قد يستغرق حتى دقيقة."),
    error: l("The scan could not be completed.", "تعذّر إكمال الفحص."),
    noScans: l("No scans yet.", "لا توجد فحوصات بعد."),
    invalid: l("not ready", "غير جاهز"), valid: l("valid", "صالح"),
    evidence: l("Evidence trail", "سجل الأدلة"), findings: l("Findings", "النتائج"),
    artifacts: l("Generated artifacts", "الملفات المولدة"), previous: l("Previous scan", "الفحص السابق"),
    browser: l("Browser verification", "التحقق بالمتصفح"), unavailable: l("unavailable", "غير متاح"),
  };
  const labels = {
    overall: l("Overall readiness", "الجاهزية الإجمالية"), score: l("Score", "الدرجة"),
    capabilities: l("Capabilities", "القدرات"), target: l("Website URL", "عنوان الموقع"),
    history: l("Recent scans", "أحدث الفحوصات"), staticOnly: l("HTTP-first scan", "فحص عبر HTTP"),
  };
  const stateNames = {
    unavailable: l("unavailable", "غير متاح"), failed: l("failed", "فشل"), discovered: l("discovered", "مكتشف"),
    documented: l("documented", "موثّق"), implemented: l("implemented", "منفّذ"), tested: l("tested", "مختبر"),
    deployed: l("deployed", "منشور"), externally_verified: l("externally verified", "مُتحقق خارجيًا"),
  };
  const capabilityNames = {
    discoverability: l("Discoverability", "قابلية الاكتشاف"), content_accessibility: l("Content accessibility", "إتاحة المحتوى"),
    ai_crawler_readiness: l("AI crawler readiness", "جاهزية زواحف الذكاء الاصطناعي"),
    structured_business_data: l("Structured business data", "بيانات الأعمال المنظمة"),
    api_discoverability: l("API discoverability", "اكتشاف واجهة API"),
    authentication_documentation: l("Authentication documentation", "توثيق المصادقة"),
    mcp_availability: l("MCP availability", "توفر MCP"), a2a_availability: l("A2A availability", "توفر A2A"),
    webmcp_discoverability: l("WebMCP discoverability", "اكتشاف WebMCP"),
    commerce_discoverability: l("Commerce discoverability", "اكتشاف التجارة"),
    technical_health: l("Technical health", "الصحة التقنية"),
  };

  const body = `
<main>
<div class="hero"><div class="wrap">
  <h1>${l("Website Intelligence", "ذكاء المواقع")}</h1>
  <p class="lead">${l("Make any public website discoverable, understandable and verifiable by AI agents. Discover, diagnose, generate, integrate, verify, monitor and improve, with evidence at every step.",
    "اجعل أي موقع عام قابلًا للاكتشاف والفهم والتحقق من قِبل وكلاء الذكاء الاصطناعي. اكتشف، شخّص، ولّد، ادمج، تحقق، راقب وحسّن، مع دليل في كل خطوة.")}</p>
  <p class="note">${l("HTTP-first. Browser verification is unavailable in this release, and is reported as such rather than assumed.",
    "الفحص عبر HTTP أولًا. التحقق بالمتصفح غير متاح في هذه النسخة، ويُذكر ذلك صراحةً بدلًا من افتراضه.")}</p>
  <form class="stack" id="scan-form">
    <div><label for="url">${labels.target}</label>
      <input id="url" name="url" type="text" placeholder="https://example.com" maxlength="2048" required autocomplete="url"></div>
    <button class="btn primary" type="submit">${words.scan}</button>
    <div class="err" id="scan-error" role="alert"></div>
  </form>
</div></div>

<section id="result" hidden><div class="wrap">
  <h2>${labels.overall}: <span id="overall"></span></h2>
  <p id="score"></p>
  <p id="meta" class="note"></p>
  <h3>${labels.capabilities}</h3>
  <div style="overflow-x:auto"><table><thead><tr><th>${labels.capabilities}</th><th>${l("State", "الحالة")}</th><th>${labels.score}</th></tr></thead><tbody id="capabilities"></tbody></table></div>
  <h3>${words.findings}</h3><div id="findings" class="grid"></div>
  <h3>${words.artifacts}</h3><div id="artifacts" class="grid"></div>
  <h3>${words.evidence}</h3><ol id="evidence"></ol>
</div></section>

<section><div class="wrap">
  <h2>${labels.history}</h2>
  <p id="history-status" role="status"></p>
  <ul id="history"></ul>
</div></section>

<section><div class="wrap">
  <h2>${l("What a scan can and cannot prove", "ما يمكن للفحص إثباته وما لا يمكنه")}</h2>
  <div class="grid">
    <article class="card"><h3>${l("Proven over HTTP", "يُثبت عبر HTTP")}</h3>
      <p>${l("Which discovery files exist, whether structured data is valid JSON, whether Markdown negotiation works, and whether a declaration for MCP, A2A, WebMCP or commerce is published.",
        "أي ملفات الاكتشاف موجودة، وهل البيانات المنظمة JSON صالح، وهل التفاوض على Markdown يعمل، وهل يوجد إعلان عن MCP أو A2A أو WebMCP أو التجارة.")}</p></article>
    <article class="card"><h3>${l("Not proven without a browser", "لا يُثبت بدون متصفح")}</h3>
      <p>${l("Whether JavaScript registers WebMCP tools, whether a tool executes, and any capability that only appears after page load. These are reported as static only.",
        "هل يسجّل JavaScript أدوات WebMCP، وهل تنفّذ الأداة، وأي قدرة تظهر فقط بعد تحميل الصفحة. تُذكر هذه كساكنة فقط.")}</p></article>
    <article class="card"><h3>${l("Never inferred", "لا يُستنتج أبدًا")}</h3>
      <p>${l("A declaration is not an implementation. Documentation does not prove deployment, and the scanner never reports a state it did not observe.",
        "الإعلان ليس تنفيذًا. التوثيق لا يثبت النشر، والفحص لا يذكر حالة لم يلاحظها.")}</p></article>
  </div>
</div></section>
</main>`;

  const script = `
const t = ${JSON.stringify({ ...words, ...labels, states: stateNames, capabilities: capabilityNames })};
const by = (id) => document.getElementById(id);
const form = by("scan-form");
function el(tag, text, cls) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (cls) node.className = cls; return node; }
function renderCapabilities(capabilities) {
  by("capabilities").replaceChildren(...capabilities.map((entry) => {
    const tr = el("tr");
    tr.append(el("td", t.capabilities[entry.capability] || entry.capability), el("td", t.states[entry.state] || entry.state), el("td", String(entry.score)));
    return tr;
  }));
}
function renderFindings(findings) {
  by("findings").replaceChildren(...findings.map((entry) => {
    const card = el("article", undefined, "card");
    card.append(el("h3", (t.capabilities[entry.capability] || entry.capability) + " · " + (t.states[entry.state] || entry.state) + " · " + entry.severity));
    card.append(el("p", entry.evidence));
    if (entry.detail) card.append(el("p", entry.detail, "note"));
    const link = el("a", entry.source); link.href = entry.source; link.rel = "noreferrer noopener";
    card.append(link);
    return card;
  }));
}
function renderArtifacts(artifacts) {
  by("artifacts").replaceChildren(...artifacts.map((artifact) => {
    const card = el("article", undefined, "card");
    card.append(el("h3", artifact.path), el("p", artifact.valid ? t.valid : t.invalid + ": " + artifact.problems.join("; ")));
    if (artifact.note) card.append(el("p", artifact.note, "note"));
    const details = el("details"); details.append(el("summary", "content"));
    const pre = el("pre", artifact.content); details.append(pre); card.append(details);
    return card;
  }));
}
function renderEvidence(evidence) {
  by("evidence").replaceChildren(...evidence.map((event) => {
    const li = el("li", event.event + " · " + event.at);
    const detail = Object.entries(event.payload || {}).map(([key, value]) => key + "=" + (Array.isArray(value) ? value.join(",") : String(value))).join(" · ");
    if (detail) li.append(el("div", detail, "note"));
    return li;
  }));
}
async function readScan(id) {
  const response = await fetch("/v1/account/website-intelligence/" + encodeURIComponent(id), { cache: "no-store" });
  if (response.status === 401) throw Error(t.signin);
  if (!response.ok) throw Error(t.error);
  const data = await response.json();
  by("result").hidden = false;
  by("overall").textContent = t.states[data.scan.overall_state] || data.scan.overall_state || "—";
  by("score").textContent = t.score + ": " + (data.scan.overall_score ?? "—") + " / 100";
  by("meta").textContent = data.scan.target + " · " + t.staticOnly + " · " + t.browser + ": " + t.unavailable +
    (data.scan.previous ? " · " + t.previous + ": " + (t.states[data.scan.previous.overall_state] || data.scan.previous.overall_state) : "");
  const readiness = data.result?.readiness;
  renderCapabilities(readiness?.capabilities || data.scan.capabilities || []);
  renderFindings(data.findings || []);
  renderArtifacts(data.artifacts || []);
  renderEvidence(data.evidence || []);
}
async function loadHistory() {
  const response = await fetch("/v1/account/website-intelligence", { cache: "no-store" });
  if (response.status === 401) { by("history-status").textContent = t.signin; return; }
  if (!response.ok) { by("history-status").textContent = t.error; return; }
  const { scans } = await response.json();
  by("history-status").textContent = scans.length ? "" : t.noScans;
  by("history").replaceChildren(...scans.map((scan) => {
    const li = el("li");
    const button = el("button", scan.target + " · " + (t.states[scan.overall_state] || "…") + " · " + scan.created_at, "btn");
    button.type = "button"; button.addEventListener("click", () => readScan(scan.id).catch((error) => { by("scan-error").textContent = error.message; }));
    li.append(button); return li;
  }));
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  by("scan-error").textContent = t.running;
  try {
    const response = await fetch("/v1/account/website-intelligence", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: form.elements.url.value }),
    });
    if (response.status === 401) throw Error(t.signin);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data?.error?.message || t.error);
    by("scan-error").textContent = "";
    await readScan(data.id);
    await loadHistory();
  } catch (error) {
    by("scan-error").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
loadHistory().catch(() => { by("history-status").textContent = t.error; });
`;

  return layout({
    active: "/website-intelligence",
    title: "Website Intelligence — Mizan AI Hub",
    description: ar
      ? "افحص موقعك العام لجاهزية وكلاء الذكاء الاصطناعي: الاكتشاف، البيانات المنظمة، MCP و A2A و WebMCP، مع أدلة قابلة للتتبع."
      : "Scan a public website for AI-agent readiness: discovery files, structured data, API/MCP/A2A/WebMCP declarations, with traceable evidence.",
    body,
    script,
    baseUrl,
    language: ar ? "ar" : "en",
    commercial: true,
  });
}

export { esc };
