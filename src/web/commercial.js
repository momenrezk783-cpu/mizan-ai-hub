import { esc, layout } from "./pages.js";
import { packages, voiceUrl } from "../commercial/shared.js";

export function commercialPage({ page, ar, baseUrl }) {
  const l = (en, arabic) => ar ? arabic : en;
  const suffix = ar ? "?lang=ar" : "";
  const accountUrl = "/account" + suffix;
  const switchUrl = (page === "home" ? "/" : "/" + page) + (ar ? "" : "?lang=ar");
  const amount = '<input name="amount" type="text" inputmode="decimal" maxlength="6" required>';
  const formLabel = (label, field) => "<div><label>" + label + field + "</label></div>";
  const button = (title) => '<button class="btn primary" type="submit">' + title + "</button>";
  const email = formLabel(l("Email", "البريد الإلكتروني"),
    '<input name="email" type="email" autocomplete="email" maxlength="254" required>');
  const name = formLabel(l("Name", "الاسم"), '<input name="name" type="text" autocomplete="name" maxlength="100">');
  const voice = `<a href="${voiceUrl}">Mizan Voice</a>`;

  // Display-only quote; never used for billing, routing or entitlement.
  const quote = new Intl.NumberFormat(ar ? "ar-EG" : "en-EG", {style:"currency",currency:"EGP"});
  const indicative = `<li><strong>GPT-OSS 20B</strong> · ${l("Input", "إدخال")}: ${quote.format(22)} · ${l("Output", "إخراج")}: ${quote.format(45)} · ${l("Rates confirmed with order", "تُؤكد الأسعار عند اعتماد الطلب")}</li>`;
  let body;
  if (page === "home") body = `
<main>
<div class="hero"><div class="wrap">
  <h1>${l("Managed AI API for Egypt", "واجهة ذكاء اصطناعي مُدارة لمصر")}</h1>
  <p class="lead">${l("Build with OpenAI-compatible AI models, prepaid Egyptian-pound credits and clear usage limits. Manage your API keys, orders and usage in one account.",
    "طوّر تطبيقاتك بنماذج ذكاء اصطناعي متوافقة مع OpenAI، ورصيد بالجنيه المصري وحدود استخدام واضحة. أدر مفاتيح API وطلباتك واستهلاكك من حساب واحد.")}</p>
  <p id="status">${l("Checking service status…", "جارٍ التحقق من حالة الخدمة…")}</p>
  <div class="cta"><a class="btn primary" href="${accountUrl}">${l("Get started", "ابدأ الآن")}</a>
  <a class="btn" href="#pricing">${l("View pricing", "شوف الأسعار")}</a>
  <a class="btn" href="#early">${l("Contact sales", "تواصل مع المبيعات")}</a></div>
</div></div>
<section id="pricing"><div class="wrap">
  <h2>${l("Prepaid credits", "الرصيد المدفوع مقدمًا")}</h2>
  <p>${l("Pay in Egyptian pounds. Your order confirms pricing and amount before you transfer funds.", "ادفع بالجنيه المصري. يوضح طلبك السعر والمبلغ قبل تحويل الأموال.")}</p>
  <h3>${l("Model prices per million tokens", "أسعار النماذج لكل مليون توكن")}</h3>
  <p>${l("Rates in Egyptian pounds per million tokens. Final rates and model access are confirmed in your order.", "الأسعار بالجنيه المصري لكل مليون توكن. يتم تأكيد السعر النهائي وإتاحة النموذج في طلبك.")}</p>
  <ul id="indicative-models">${indicative}</ul>
  <div id="catalog" class="card">
    <h3>${l("Model catalog", "كتالوج النماذج")}</h3>
    <label>${l("Search models", "ابحث عن نموذج")}<input id="catalog-search" type="text" placeholder="GPT, Claude, Gemini, DeepSeek…" maxlength="120"></label>
    <p id="catalog-status" role="status">${l("Loading model prices…", "جارٍ تحميل أسعار النماذج…")}</p>
    <div style="overflow-x:auto"><table><thead><tr><th>${l("Model", "النموذج")}</th><th>${l("Input / 1M", "إدخال / مليون")}</th><th>${l("Output / 1M", "إخراج / مليون")}</th></tr></thead><tbody id="catalog-rows"></tbody></table></div>
    <div class="cta"><button id="catalog-prev" class="btn" type="button" disabled>${l("Previous", "السابق")}</button><button id="catalog-next" class="btn" type="button" disabled>${l("Next", "التالي")}</button></div>
    <p class="note">${l("Catalog prices are quotes; access is confirmed with your order. Other billing units require a separate quote.", "أسعار الكتالوج عروض سعر؛ يتم تأكيد الإتاحة مع طلبك. وحدات المحاسبة الأخرى تحتاج عرض سعر منفصل.")}</p>
  </div>
  <ul id="models" hidden></ul>
  <div class="grid">
    <article class="card"><h3>${l("1. Create an account", "١. أنشئ حسابك")}</h3><p>${l("Sign in with your email and confirm your order.", "سجّل دخولك ببريدك وأكّد طلبك.")}</p></article>
    <article class="card"><h3>${l("2. Pay in EGP", "٢. ادفع بالجنيه")}</h3><p>${l("Follow the wallet instructions in your account when payment is available and submit the transfer reference.", "اتبع تعليمات المحفظة داخل حسابك عند إتاحة الدفع وأرسل رقم العملية.")}</p></article>
    <article class="card"><h3>${l("3. Activate your API", "٣. فعّل واجهة API")}</h3><p>${l("Target activation: 15–30 minutes after payment confirmation, subject to provider readiness. Use the models enabled for your order.", "الوقت المستهدف للتفعيل: ١٥–٣٠ دقيقة بعد تأكيد الدفع، حسب جاهزية المزود. استخدم النماذج المفعّلة لطلبك.")}</p></article>
  </div>
  <p class="note">${l("Create your account at no charge. Egyptian mobile wallet payment instructions appear in your account when your order is ready for payment.", "أنشئ حسابك دون رسوم. تظهر تعليمات الدفع بالمحفظة المصرية داخل حسابك عندما يصبح طلبك جاهزًا للدفع.")}</p>
</div></section>
<section id="solutions"><div class="wrap">
  <h2>${l("Solutions for businesses", "حلول للشركات")}</h2>
  <div class="grid">
    <article class="card"><h3>${l("Managed AI API", "واجهة ذكاء اصطناعي مُدارة")}</h3><p>${l("OpenAI-compatible text chat, prepaid EGP credits and spending limits.", "دردشة نصية متوافقة مع OpenAI، رصيد بالجنيه وحدود إنفاق.")}</p><a href="${accountUrl}">${l("Create an account", "أنشئ حسابًا")}</a></article>
    <article class="card"><h3>${l("Model hosting & customization", "استضافة وتخصيص النماذج")}</h3><p>${l("Request a feasibility assessment for private hosting or fine-tuning. Scope, funding and price must be agreed before delivery.", "اطلب تقييم إمكانية الاستضافة الخاصة أو التدريب المخصص. يتم الاتفاق على النطاق والتمويل والسعر قبل التنفيذ.")}</p><a href="#early">${l("Discuss requirements", "ناقش احتياجاتك")}</a></article>
    <article class="card"><h3>${l("AI visibility", "ظهور المواقع للذكاء الاصطناعي")}</h3><p>${l("Explore website visibility assessment.", "استكشف تقييم ظهور موقعك للذكاء الاصطناعي.")}</p><a href="/visibility">${l("Learn more", "اعرف المزيد")}</a></article>
  </div>
</div></section>
<section id="early"><div class="wrap">
  <h2>${l("Contact sales", "تواصل مع المبيعات")}</h2>
  <p>${l("Leave your email to discuss an order or a business solution.", "اترك بريدك للتواصل بشأن طلبك أو حلول الشركات.")}</p>
  <form class="stack" id="early-form">${name}${email}
    <label><input name="voice" type="checkbox"> ${l("I’m also interested in Mizan Voice", "أرغب أيضًا في معرفة المزيد عن Mizan Voice")}</label>
    ${button(l("Send enquiry", "أرسل طلبك"))}
  </form>
</div></section>
<section><div class="wrap"><h2>Mizan Voice</h2><p>${l("Explore managed voice services from Mizan.", "اكتشف خدمات الصوت المُدارة من ميزان.")}</p>${voice}</div></section>
</main>`;

  if (page === "docs") body = `
<main class="wrap hero">
<h1>${l("Managed AI API documentation", "توثيق واجهة الذكاء الاصطناعي")}</h1>
<p>${l("Mizan Consult offers separate products: Mizan Voice, Mizan API Gate, and Mizan AI Management OS. This site documents API Gate, currently in early access.", "ميزان كونسلت بيقدم منتجات مستقلة: ميزان Voice، وميزان API Gate، وميزان AI Management OS. التوثيق هنا لـ API Gate، المتاح بوصول مبكر.")}</p>
<ul>
<li><a href="https://www.mizanconsult.com/">Mizan Voice</a>: ${l("Egyptian Arabic business voice agent. Channels and actions depend on the business setup.", "وكيل صوتي للأعمال بالمصري. القنوات والإجراءات بتعتمد على إعدادات كل نشاط.")}</li>
<li>Mizan API Gate: ${l("Managed text model API; model availability and account access are checked separately.", "واجهة مُدارة لنماذج النصوص. توافر النموذج وصلاحية الحساب بيتحققوا بشكل منفصل.")}</li>
<li>Mizan AI Management OS: ${l("Separate business operations workspace. This API contract does not describe its availability or routes.", "مساحة مستقلة لتشغيل الأعمال. التوثيق ده ما بيحددش حالة تشغيلها أو واجهاتها.")}</li>
</ul>
<p><a href="/.well-known/api-catalog">API Catalog</a> · <a href="/openapi.json">OpenAPI</a> · <a href="/auth.md">${l("Access instructions", "تعليمات الوصول")}</a></p>
<h2>${l("Discovery and availability", "الاكتشاف وحالة التوفر")}</h2>
<ul>
<li><a href="/v1/services">/v1/services</a> · <a href="/v1/pricing">/v1/pricing</a> · <a href="/v1/status">/v1/status</a>: ${l("Service descriptions, pricing and general status. Your account can have different access.", "تعريف الخدمات، والأسعار، والحالة العامة. الصلاحيات بتختلف حسب حسابك.")}</li>
<li><a href="/v1/catalog">/v1/catalog</a>: ${l("Public model discovery and indicative EGP quotes, not permission to use a model. Use /v1/models with a key for account-accessible models.", "دليل عام للنماذج بأسعار إرشادية بالجنيه، مش تصريح لاستخدام النماذج. استخدم ‎/v1/models‎ بالمفتاح عشان تعرف المتاح لحسابك.")}</li>
<li><a href="/v1/marketplace">/v1/marketplace</a>: ${l("Public skill descriptions include business writing, code review, data analysis and research synthesis. Install and select a skill through an authorized account before use. A managed MCP gateway is planned, not an available service.", "وصف عام لمهارات الكتابة للأعمال ومراجعة الكود وتحليل البيانات وتلخيص الأبحاث. ثبّت واختار المهارة من حساب مصرح له قبل الاستخدام. بوابة MCP المُدارة مخطط لها ومش خدمة متاحة.")}</li>
</ul>
<p>${l("Connection options include Gmail, Google Sheets, Google Drive, GitHub, Telegram and Zoho CRM when configured and authorized. A connection alone does not authorize tool execution.", "خيارات الربط تشمل Gmail وGoogle Sheets وGoogle Drive وGitHub وTelegram وZoho CRM حسب الإعدادات وموافقتك. الربط لوحده مش إذن بتشغيل الأدوات.")}</p>
<p>${l("Operational verification is pending for Marketplace tools such as text statistics, JSON formatting and read-only Gmail profile access. Chat does not automatically call external tools.", "التحقق التشغيلي لسه مطلوب لأدوات زي إحصاءات النص وتنسيق JSON وقراءة بيانات ملف Gmail بس. الدردشة مش بتشغّل أدوات خارجية تلقائيًا.")}</p>
<h2>${l("Make a text request", "اعمل طلب نصي")}</h2>
<ol>
<li>${l("Verify your email in your customer account.", "أكّد بريدك الإلكتروني من حساب العميل.")}</li>
<li>${l("When checkout is available, top up in EGP and choose a monthly limit.", "عند توفر الدفع، اشحن رصيدك بالجنيه المصري واضبط سقف الإنفاق الشهري.")}</li>
<li>${l("Create an API key and save it securely. The full key appears once.", "أنشئ مفتاح API واحفظه بأمان. يُعرض المفتاح الكامل مرة واحدة.")}</li>
<li>${l("Use a model ID returned by the models endpoint.", "استخدم معرّف نموذج من قائمة النماذج.")}</li>
</ol>
<pre>curl ${esc(baseUrl)}/v1/models \\
  -H "Authorization: Bearer $MIZAN_API_KEY"

curl ${esc(baseUrl)}/v1/chat/completions \\
  -H "Authorization: Bearer $MIZAN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"MODEL_ID","messages":[{"role":"user","content":"Hello"}],"max_tokens":128}'</pre>
<p>${l("Use the /v1 base URL with clients that support OpenAI-style text chat. The original /v1/ai/chat/completions path is also accepted. Available chat requests return a single text choice without streaming.",
  "استخدم عنوان /v1 الأساسي مع تطبيقات الدردشة النصية المتوافقة مع OpenAI. يعمل المسار الأصلي /v1/ai/chat/completions أيضًا. تُرجع الدردشة إجابة نصية واحدة دون بث.")}</p>
<h2>Python</h2><pre>import os\nfrom openai import OpenAI\nclient = OpenAI(base_url="${esc(baseUrl)}/v1", api_key=os.environ["MIZAN_API_KEY"])\nprint(client.chat.completions.create(model="MODEL_ID", messages=[{"role":"user","content":"Hello"}], max_tokens=128).choices[0].message.content)</pre>\n<h2>JavaScript</h2><pre>import OpenAI from "openai";\nconst client = new OpenAI({baseURL:"${esc(baseUrl)}/v1",apiKey:process.env.MIZAN_API_KEY});\nconst r = await client.chat.completions.create({model:"MODEL_ID",messages:[{role:"user",content:"Hello"}],max_tokens:128});\nconsole.log(r.choices[0].message.content);</pre>\n<p>${l("402 means a credit or spending limit was reached. 429 means the request rate was exceeded. Failed inference does not use customer credit.",
  "يشير 402 إلى بلوغ حد الرصيد أو الإنفاق، ويشير 429 إلى تجاوز معدل الطلبات. لا تُخصم رسوم عند فشل النموذج.")}</p>
<a href="${accountUrl}">${l("Open your account", "افتح حسابك")}</a></main>`;

  if (page === "account") body = `
<main>
<div class="hero"><div class="wrap">
  <h1>${l("Customer account", "حساب العميل")}</h1>
  <p id="status">${l("Checking service status…", "جارٍ التحقق من حالة الخدمة…")}</p>
  <p><a class="btn primary" href="/auth/google/start">${l("Sign in with Google", "سجّل الدخول بحساب Google")}</a></p>
  <form class="stack" id="login">${name}${email}
    <details><summary>${l("Link an existing Hub account", "اربط حساب ميزان الحالي")}</summary>
    ${formLabel(l("Existing API key", "مفتاح API الحالي"), '<input name="legacy_key" type="password" autocomplete="off">')}</details>
    ${button(l("Email me a sign-in link", "أرسل رابط تسجيل الدخول"))}
  </form>
  <button class="btn primary" id="verify" hidden>${l("Verify and sign in", "أكّد البريد وسجّل الدخول")}</button>
  <div id="dashboard" hidden>
    <p id="identity"></p><p><a href="/sovereignty${suffix}">${l("Sovereignty, privacy and deployment choices", "السيادة والخصوصية وخيارات التشغيل")}</a></p><p id="wallet"></p><div id="launch-offer" hidden><h2>${l("Order and activation", "الطلب والتفعيل")}</h2><p id="launch-detail"></p><p class="note">${l("Target activation: 15–30 minutes after payment confirmation, subject to provider readiness.", "الوقت المستهدف للتفعيل: ١٥–٣٠ دقيقة بعد تأكيد الدفع، حسب جاهزية المزود.")}</p><button class="btn" id="launch-accept" hidden>${l("Confirm order and terms", "تأكيد الطلب والشروط")}</button> <button class="btn" id="launch-cancel" hidden>${l("Cancel / request refund", "إلغاء / طلب استرداد")}</button><form class="stack" id="wallet-report" hidden><p id="wallet-instructions"></p>${formLabel(l("Transfer reference","رقم العملية"), '<input name="reference" maxlength="100" required>')}${button(l("Report transfer for review","إرسال رقم العملية للمراجعة"))}</form></div>
    <form class="stack" id="limit">${formLabel(l("Monthly spending limit in EGP", "سقف الإنفاق الشهري بالجنيه"), amount)}
    ${button(l("Save limit", "احفظ الحد"))}</form>
    <button class="btn" id="logout">${l("Sign out", "سجّل الخروج")}</button>
  </div>
</div></div>
<div id="data" hidden>
  <section><div class="wrap">
    <h2>${l("Payments, credits and invoices", "المدفوعات والرصيد والفواتير")}</h2>
    <a class="btn" href="#support">${l("Request an order or contact support", "اطلب خدمة أو تواصل مع الدعم")}</a>
    <p id="payment-info">${l("Egyptian mobile wallet · EGP. Payment instructions will appear here when your order is payable.", "محفظة إلكترونية مصرية · بالجنيه. تظهر تعليمات الدفع عندما يصبح طلبك جاهزًا للدفع.")}</p>
    <form class="stack" id="topup" hidden>
      ${formLabel(l("Top-up in EGP (25–499)", "الشحن بالجنيه المصري (٢٥–٤٩٩)"), amount)}
      <div class="cta">${packages.map((p) => p / 100).map((n) => `<button class="btn package" type="button" value="${n}">EGP ${n}</button>`).join("")}</div>
      ${formLabel(l("Payment provider", "مزوّد الدفع"), '<select name="provider"></select>')}
      <fieldset id="billing" hidden disabled><legend>${l("Paymob billing details", "بيانات فوترة Paymob")}</legend>
      ${[["first_name","First name","الاسم الأول"],["last_name","Last name","اسم العائلة"],
         ["phone","Phone (+20)","الهاتف (+٢٠)"],["city","City","المدينة"],["street","Street","الشارع"],
         ["building","Building","المبنى"]].map(([field,en,arabic]) => formLabel(l(en,arabic),
         `<input type="text" maxlength="100" name="${field}" required>`)).join("")}</fieldset>
      ${button(l("Continue to checkout", "انتقل إلى الدفع"))}
    </form>
    <button class="btn" id="fixture-confirm" hidden>${l("Confirm simulated payment", "أكّد الدفع التجريبي")}</button>
    <ul id="topups"></ul>
  </div></section>
  <section><div class="wrap"><h2>${l("Model pricing and monthly usage", "أسعار النماذج والاستخدام الشهري")}</h2>
    <p>${l("Model prices are in EGP per million input/output tokens.", "الأسعار بالجنيه المصري لكل مليون رمز إدخال أو إخراج.")}</p>
    <ul id="models"></ul><ul id="usage"></ul>
  </div></section>
  <section><div class="wrap"><h2>${l("API keys", "مفاتيح API")}</h2>
    <form class="stack" id="key-form">${formLabel(l("Key label", "اسم المفتاح"),
      '<input type="text" name="label" maxlength="60">')}${button(l("Create key", "أنشئ مفتاحًا"))}</form>
    <pre id="new-key" class="keybox" hidden></pre><ul id="keys"></ul>
  </div></section>
  <section><div class="wrap"><h2>${l("Support", "الدعم")}</h2>
    <form class="stack" id="support">
      ${formLabel(l("Subject", "الموضوع"), '<input type="text" name="subject" maxlength="120" required>')}
      ${formLabel(l("Message", "الرسالة"), '<textarea name="message" maxlength="4000" required></textarea>')}
      ${button(l("Send support request", "أرسل طلب دعم"))}
    </form><ul id="tickets"></ul>
    <p>${voice}</p><button class="btn" id="voice-interest">${l("Ask about Mizan Voice", "استفسر عن Mizan Voice")}</button>
  </div></section>
</div></main>`;

  const words = {
    available: l("Available", "متاح"), unavailable: l("Unavailable", "غير متاح"),
    inference: l("Inference", "تشغيل النماذج"), checkout: l("Checkout", "الدفع"),
    preview: l("Local fixtures · simulated payments and inference", "معاينة محلية · محاكاة الدفع وتشغيل النماذج"),
    sandbox: l("Merchant sandbox · test payments", "بيئة اختبار التاجر · مدفوعات تجريبية"),
    sent: l("Check your email for a sign-in link.", "تحقق من بريدك لفتح رابط تسجيل الدخول."),
    received: l("Received", "تم الاستلام"), retry: l("The request could not be completed.", "تعذّر إتمام الطلب."),
    balance: l("Available credit", "الرصيد المتاح"), revoke: l("Revoke", "ألغِ المفتاح"),
    verify: l("Open fixture verification link", "افتح رابط التأكيد التجريبي"),
    fixtureLink: l("Fixture sign-in link ready.", "رابط تسجيل الدخول التجريبي جاهز."),
    invoice: l("Download invoice", "نزّل الفاتورة"), pay: l("Resume checkout", "تابع الدفع"),
    quoteRequired: l("Request quote", "اطلب سعرًا"),
    catalogFailed: l("Could not load the full catalog. The reference price above is not a current quote.", "تعذر تحميل الكتالوج الكامل. السعر المرجعي أعلاه ليس عرض سعر حاليًا."),
    catalogCount: l("Models", "نموذج"),
    noMatches: l("No matching models.", "لا توجد نماذج مطابقة."),
    noModels: l("Your model access is confirmed with your order.", "يتم تأكيد النماذج المتاحة لك عند اعتماد طلبك."),
    orderActivation: l("Model access is activated per order", "يتم تفعيل النماذج لكل طلب"),
    paymentPending: l("Payment instructions appear with an approved order", "تظهر تعليمات الدفع عند اعتماد الطلب"),
    paymentReady: l("Your wallet payment instructions are ready below.", "تعليمات الدفع بالمحفظة جاهزة بالأسفل."),
    statusUnknown: l("Service status temporarily unavailable.", "حالة الخدمة غير متاحة مؤقتًا."),
    orderHelp: l("Request an order or ask about your activation.", "اطلب خدمة أو استفسر عن التفعيل."),
    charged: l("Charged", "المبلغ المخصوم"), copy: l("Copy this key now. It is shown once.", "انسخ المفتاح الآن، فهو يُعرض مرة واحدة."),
    ready: l("Queued", "في قائمة الانتظار"),
    running: l("Sending", "جارٍ الإرسال"),
    review: l("Under review", "قيد المراجعة"), paid: l("Paid", "تم الدفع"),
    refunded: l("Refunded", "تم رد المبلغ"), partially_refunded: l("Partially refunded", "تم رد جزء من المبلغ"),
    expired: l("Expired", "منتهي الصلاحية"), pending: l("Pending payment", "بانتظار الدفع"),
    creating: l("Creating checkout", "جارٍ إنشاء جلسة الدفع"), done: l("Synced", "تمت المزامنة"),
    active: l("Active", "نشط"), awaiting_provider: l("Awaiting provider", "بانتظار المزوّد"),
    awaiting_credits: l("Awaiting credits", "بانتظار شحن الرصيد"), under_review: l("Under review", "قيد المراجعة"),
    spending_limit: l("Spending limit reached", "تم بلوغ سقف الإنفاق"),
  };
  const script = `
const t = ${JSON.stringify(words)};
const by = (id) => document.getElementById(id);
const msg = (text) => { by("notice").textContent = text; };
const egp = (n) => new Intl.NumberFormat(${ar ? '"ar-EG"' : '"en-EG"'}, {
  style: "currency", currency: "EGP", maximumFractionDigits: 6
}).format(n);
async function api(path, method, data, extra) {
  const opt = method ? { method, headers: { "content-type": "application/json", ...extra },
    body: JSON.stringify(data || {}) } : {};
  const response = await fetch(path, opt);
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error?.message || t.retry), { status: response.status });
  return result;
}
function attach(id, fn) {
  by(id)?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submit = e.submitter;
    if (submit) submit.disabled = true;
    msg("");
    try { await fn(Object.fromEntries(new FormData(e.target)), e.target); }
    catch (error) { msg(${ar} ? t.retry : error.message); }
    finally { if (submit) submit.disabled = false; }
  });
}
function action(id, fn) {
  by(id)?.addEventListener("click", async () => {
    const button = by(id);
    button.disabled = true;
    try { await fn(); } catch (error) { msg(${ar} ? t.retry : error.message); }
    finally { button.disabled = false; }
  });
}
function link(title, href) {
  const node = document.createElement("a");
  node.textContent = title;
  node.href = href;
  return node;
}
function items(target, values, render) {
  if (!by(target)) return;
  by(target).replaceChildren(...values.map((value) => {
    const li = document.createElement("li");
    render(li, value);
    return li;
  }));
}
function showStatus(data) {
  if (by("status")) by("status").textContent =
    (data.mode === "fixture" ? t.preview + " · " : data.mode === "sandbox" ? t.sandbox + " · " : "") +
    (data.inference === "available" ? t.inference + " · " + t.available : t.orderActivation) + " / " + (data.checkout === "available" || data.manual_wallet ? t.checkout + " · " + t.available : t.paymentPending);
  if (by("indicative-models")) {
    if (!by("catalog")) by("indicative-models").hidden = data.models.length > 0;
    by("models").hidden = !data.models.length;
  }
  items("models", data.models.length ? data.models : [null], (li, model) => {
    li.textContent = model ? model.id + " · " + (${ar} ? "إدخال: " : "Input: ") + egp(model.input_micros_per_million / 1e6) + " / " + (${ar} ? "إخراج: " : "Output: ") +
      egp(model.output_micros_per_million / 1e6) + " · " + t[model.available ? "available" : "unavailable"] : t.noModels;
  });
}
const locale = ${JSON.stringify(ar ? "ar" : "en")};
let catalogModels = [], catalogPage = 0;
function renderCatalog() {
  const q = by("catalog-search").value.trim().toLowerCase();
  const filtered = catalogModels.filter(m => (m.name + " " + m.id).toLowerCase().includes(q));
  const size = 25;
  const count = Math.ceil(filtered.length / size);
  catalogPage = Math.max(0, Math.min(catalogPage, count-1));
  by("catalog-status").textContent = filtered.length ? filtered.length + " " + t.catalogCount + " · " + (catalogPage+1) + "/" + count : t.noMatches;
  by("catalog-prev").disabled = catalogPage === 0;
  by("catalog-next").disabled = catalogPage+1 >= count;
  by("catalog-rows").replaceChildren(...filtered.slice(catalogPage*size,(catalogPage+1)*size).map(m=>{
    const row = document.createElement("tr");
    for (const value of [m.name + " · " + m.id,
      m.text_token_quote ? egp(m.input_micros_per_million/1e6) : t.quoteRequired,
      m.text_token_quote ? egp(m.output_micros_per_million/1e6) : t.quoteRequired]) {
      const td = document.createElement("td"); td.textContent = value; row.append(td);
    }
    return row;
  }));
}
if (by("catalog")) {
  by("catalog-search").addEventListener("input",()=>{catalogPage=0;renderCatalog();});
  by("catalog-prev").addEventListener("click",()=>{catalogPage--;renderCatalog();});
  by("catalog-next").addEventListener("click",()=>{catalogPage++;renderCatalog();});
  api("/v1/catalog").then(data=>{
    catalogModels=data.models;
    by("indicative-models").hidden=true;
    renderCatalog();
  }).catch(()=>{by("catalog-status").textContent=t.catalogFailed;});
}
attach("early-form", async (data, form) => {
  await api("/v1/early-access", "POST", { ...data, locale, voice: data.voice === "on" });
  form.reset(); msg(t.received);
});
attach("login", async (data, form) => {
  const result = await api("/v1/account/login", "POST", { ...data, locale });
  form.reset(); msg(result.fixture_verification_url ? t.fixtureLink : t.sent);
  if (result.fixture_verification_url) by("notice").append(" · ", link(t.verify, result.fixture_verification_url));
});
let verifyToken;
function readLink() {
  const match = /^#verify=([a-f0-9]{64})$/.exec(location.hash);
  if (match && by("verify")) {
    verifyToken = match[1];
    history.replaceState(null, "", location.pathname + location.search);
    by("verify").hidden = false;
  }
}
addEventListener("hashchange", readLink);
readLink();
action("verify", async () => {
  await api("/v1/account/verify", "POST", { token: verifyToken });
  verifyToken = null; by("verify").hidden = true; await refresh();
});
action("logout", async () => { await api("/v1/account/logout", "POST"); location.reload(); });
action("voice-interest", async () => { await api("/v1/account/voice-interest", "POST"); msg(t.received); });
const fixtureId = new URLSearchParams(location.search).get("fixture");
action("fixture-confirm", async () => {
  await api("/v1/account/topups/fixture-confirm", "POST", { id: fixtureId });
  history.replaceState(null, "", location.pathname + (locale === "ar" ? "?lang=ar" : ""));
  by("fixture-confirm").hidden = true;
  await refresh();
});
function piastres(value) {
  const digits = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
  const normalized = value.trim().replace(/[٠-٩۰-۹]/g, (digit) => digits.indexOf(digit) % 10).replace("٫", ".");
  if (!/^\\d{1,3}(\\.\\d{1,2})?$/.test(normalized)) throw new Error(t.retry);
  return Math.round(Number(normalized) * 100);
}
attach("limit", async (data) => {
  await api("/v1/account/limit", "POST", { piastres: piastres(data.amount) }); await refresh();
});
attach("key-form", async (data, form) => {
  const key = await api("/v1/account/keys", "POST", data);
  by("new-key").textContent = t.copy + "\\n" + key.key;
  by("new-key").hidden = false; form.reset(); await refresh();
});
attach("support", async (data, form) => {
  await api("/v1/account/support", "POST", data); form.reset(); await refresh(); msg(t.received);
});
function billingToggle() {
  const billing = by("billing");
  billing.hidden = billing.disabled = by("topup").elements.provider.value !== "paymob";
}
by("topup")?.elements.provider.addEventListener("change", billingToggle);
document.querySelectorAll(".package").forEach((button) => button.addEventListener("click", () => {
  by("topup").elements.amount.value = button.value;
}));
let checkout;
let offer;
attach("wallet-report",async data=>{await api("/v1/account/launch/wallet-report","POST",{id:offer.id,reference:data.reference});await refresh();});
action("launch-accept", async () => { await api("/v1/account/launch/accept","POST",{id:offer.id,revision:offer.revision,accept_terms:true}); await refresh(); });
action("launch-cancel", async () => { await api("/v1/account/launch/cancel","POST",{id:offer.id,revision:offer.revision}); await refresh(); });
attach("topup", async (data) => {
  const payload = { ...data, piastres: piastres(data.amount) };
  const serialized = JSON.stringify(payload);
  if (checkout?.body !== serialized) checkout = { body: serialized, key: crypto.randomUUID() };
  const result = await api("/v1/account/topups", "POST", payload, { "idempotency-key": checkout.key });
  if (result.checkout_url) {
    const checkoutUrl = new URL(result.checkout_url);
    if (result.mode === "fixture" && locale === "ar") checkoutUrl.searchParams.set("lang", "ar");
    location.assign(checkoutUrl.href);
  }
  else { await refresh(); msg(t[result.state] ?? result.state); }
});
async function refresh() {
  if (!by("dashboard")) {
    try { showStatus(await api("/v1/status")); }
    catch { by("status").textContent = t.statusUnknown; }
    return;
  }
  let data;
  try { data = await api("/v1/account"); }
  catch (error) {
    if (error.status !== 401) throw error;
    by("login").hidden = false;
    by("dashboard").hidden = by("data").hidden = true;
    try { showStatus(await api("/v1/status")); }
    catch { by("status").textContent = t.statusUnknown; }
    return;
  }
  showStatus(data);
  by("dashboard").hidden = by("data").hidden = false;
  by("login").hidden = true;
  by("identity").textContent = data.account.email + " · " + t[data.account.activation];
  by("wallet").textContent = t.balance + " · " + egp(data.wallet.available_micros / 1e6);
  by("limit").elements.amount.value = data.wallet.monthly_limit_micros / 1e6;
  const provider = by("topup").elements.provider;
  provider.replaceChildren(...data.processors.map((name) => new Option(name, name)));
  by("topup").hidden = data.processors.length === 0;
  offer = data.launch_offer;
  const manual = data.manual_wallet;
  by("payment-info").textContent = manual ? t.paymentReady : t.paymentPending + " · " + t.orderHelp;
  by("wallet-report").hidden = !manual;
  if(manual) by("wallet-instructions").textContent = (locale==="ar" ? "حوّل المبلغ المحدد مرة واحدة إلى المحفظة التالية، ثم أرسل رقم العملية. لا يتم تفعيل الخدمة قبل المراجعة وتوفير السعة: " : manual.message+" Wallet: ") + manual.number + " · " + egp(manual.amount_piastres/100);
  by("launch-offer").hidden = !offer;
  if (!offer) {
    by("topup").elements.amount.readOnly = false;
    document.querySelectorAll(".package").forEach(button=>button.hidden=false);
  }
  if (offer) {
    const states = locale === "ar" ? {offered:"عرض",payment_pending:"بانتظار الدفع",verified_payment:"تم التحقق من الدفع",capacity_pending:"بانتظار السعة",provider_activation:"جارٍ تفعيل المزوّد",service_ready:"الخدمة جاهزة",refund_requested:"طلب استرداد",cancelled:"ملغى",expired:"منتهي",suspended:"موقوف",refunded:"تم الاسترداد",under_review:"قيد المراجعة"} : {};
    const terms = locale === "ar" ? "الدفع لا يفعّل الخدمة. يتم توفير السعة بعد تسوية الأموال. عند فشل التفعيل أو إلغائه قبل الاستخدام، اطلب استردادًا كاملًا من الدعم. الاستخدام محدود. لكل عميل دورة ممولة مستقلة، وتنتهي السعة خلال سبعة أيام من توفيرها دون تجديد تلقائي. تتم مراجعة الرصيد غير المستخدم وأي استرداد مستحق يدويًا." : offer.terms;
    by("launch-detail").textContent = (states[offer.state] || offer.state.replaceAll("_"," ")) + " · " + egp(offer.amount_piastres/100) + " · " + new Date(offer.activation_deadline).toLocaleString() + " · " + terms;
    by("launch-accept").hidden = offer.state !== "offered";
    by("launch-cancel").hidden = !["offered","payment_pending","verified_payment","capacity_pending","provider_activation"].includes(offer.state);
    by("topup").elements.amount.value = (offer.amount_piastres/100).toString();
    by("topup").elements.amount.readOnly = true;
    document.querySelectorAll(".package").forEach(button=>button.hidden=true);
  }
  billingToggle();
  by("fixture-confirm").hidden = data.mode !== "fixture" ||
    !data.topups.some((entry) => entry.id === fixtureId && entry.state === "pending");
  items("topups", data.topups, (li, p) => {
    li.textContent = egp(p.piastres / 100) + " · " + t[p.state] +
      (p.invoice_number ? " · " + p.invoice_number : p.invoice_state ? " · " + t[p.invoice_state] : "");
    if (p.invoice_download) li.append(" · ", link(t.invoice, p.invoice_download));
    if (p.checkout_url && data.processors.includes(p.provider)) li.append(" · ", link(t.pay, p.checkout_url));
  });
  items("usage", data.usage, (li, u) => {
    li.textContent = u.model + " · " + u.input_tokens + " / " + u.output_tokens + " · " + t.charged + " " + egp(u.charged_micros / 1e6);
  });
  items("tickets", data.tickets, (li, ticket) => { li.textContent = (ticket.ticket_number || ticket.id) + " · " + t[ticket.state]; });
  const keys = await api("/v1/account/keys");
  items("keys", keys.keys.filter((key) => !key.revoked_at), (li, key) => {
    li.textContent = key.label + " · " + key.masked + " ";
    const button = document.createElement("button");
    button.type = "button"; button.className = "btn"; button.textContent = t.revoke;
    button.onclick = async () => {
      button.disabled = true;
      try { await api("/v1/account/keys/" + key.id, "DELETE"); await refresh(); }
      catch (error) { msg(${ar} ? t.retry : error.message); button.disabled = false; }
    };
    li.append(button);
  });
}
if (by("status")) refresh().catch(() => msg(t.retry));
`;
  body += `<div class="wrap"><p id="notice" role="status" aria-live="polite"></p><a href="${switchUrl}">${ar ? "English" : "العربية"}</a></div>`;
  return layout({ active: page === "home" ? "/" : "/" + page, title: "Mizan AI Hub", description: l("Managed AI API for Egypt", "واجهة ذكاء اصطناعي مُدارة لمصر"),
    body, script, baseUrl, language: ar ? "ar" : "en", commercial: true });
}
