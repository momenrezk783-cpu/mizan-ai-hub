// Public sovereignty and deployment page.
//
// It states boundaries, not certifications. Every claim here is one the architecture in
// src/sovereignty/ can support today; BYOC and customer key custody are marked unavailable
// until commercial approval.

import { layout } from "./pages.js";

export function sovereigntyPage({ baseUrl = "", ar = false }) {
  const l = (en, arabic) => (ar ? arabic : en);
  const body = `
<main class="wrap hero">
<h1>${l("Sovereignty and privacy", "السيادة والخصوصية")}</h1>
<p class="lead">${l("AI Freedom. Customer Control. Verifiable Accountability.",
    "حرية الذكاء الاصطناعي. تحكم العميل. مساءلة قابلة للتحقق.")}</p>
<p>${l("Mizan gives customers powerful AI models, skills and integrations without requiring them to surrender control of their accounts, data, permissions or business operations. Mizan Core remains responsible for intelligence and orchestration. AI Hub governs capability discovery, identity, entitlements and integrations. Glass Box provides accountability. Composio is optional integration infrastructure, not Mizan's reasoning engine.",
    "ميزان يمنح العملاء نماذج ومهارات وتكاملات قوية دون أن يطلب منهم التنازل عن التحكم في حساباتهم أو بياناتهم أو صلاحياتهم أو عملياتهم. يبقى Mizan Core مسؤولًا عن الذكاء والتنسيق. يدير AI Hub اكتشاف القدرات والهوية والاستحقاقات والتكاملات. ويوفر Glass Box المساءلة. وComposio بنية تكامل اختيارية وليست محرك تفكير ميزان.")}</p>

<h2>${l("What we can promise", "ما نستطيع التعهد به")}</h2>
<ul>
<li>${l("Prompts, messages, tool arguments, tool results, files, OAuth tokens and provider credentials are not stored in Mizan's database. They pass through memory only.",
    "لا تُخزَّن المطالبات أو الرسائل أو وسائط الأدوات أو نتائجها أو الملفات أو رموز OAuth أو بيانات المزود في قاعدة بيانات ميزان. تمر عبر الذاكرة فقط.")}</li>
<li>${l("Glass Box records who authorized an operation, the skill and tool, tenant and connected-account references, permission scope, status, timestamps, sanitized errors, resource usage and verification evidence. It does not store private reasoning or tool payloads.",
    "يسجل Glass Box من أذن بالعملية، والمهارة والأداة، ومراجع المستأجر والحساب المتصل، ونطاق الصلاحية، والحالة، والتوقيتات، والأخطاء المنقّاة، واستهلاك الموارد، وأدلة التحقق. ولا يخزن التفكير الخاص أو حمولات الأدوات.")}</li>
<li>${l("Tenant identity comes from a verified key or session, never from request input. Tool grants are tenant-scoped and version-pinned.",
    "هوية المستأجر تأتي من مفتاح أو جلسة موثقة، لا من مدخلات الطلب. تصاريح الأدوات مرتبطة بالمستأجر وبإصدار محدد.")}</li>
<li>${l("Customers can revoke provider consent and local grants. Support access is granted by the customer, scoped, limited to 72 hours and revocable.",
    "يمكن للعميل إلغاء موافقة المزود والتصاريح المحلية. ووصول الدعم يمنحه العميل، بنطاق محدد، ولمدة أقصاها 72 ساعة، وقابل للإلغاء.")}</li>
</ul>

<h2>${l("What we cannot promise", "ما لا نستطيع التعهد به")}</h2>
<ul>
<li>${l("Complete zero-access privacy. An integration provider holds connected accounts and encrypted credentials, and decrypts them in memory to call the provider. Mizan receives the tool result and holds the integration API key unless a narrower credential is agreed.",
    "خصوصية كاملة بلا وصول. مزود التكامل يحتفظ بالحسابات المتصلة والبيانات المشفرة ويفك تشفيرها في الذاكرة لاستدعاء المزود. ويستلم ميزان نتيجة الأداة ويحتفظ بمفتاح التكامل ما لم يتم الاتفاق على تصريح أضيق.")}</li>
<li>${l("Air-gapped operation. BYOC still reaches provider APIs, its release registry, Temporal Cloud for background jobs and optionally external search models.",
    "تشغيل معزول تمامًا. لا يزال BYOC يصل إلى واجهات المزودين وسجل الإصدارات وTemporal Cloud للمهام الخلفية وربما نماذج بحث خارجية.")}</li>
<li>${l("That a cloud administrator or an approved support engineer can never reach data. BYOC customers control their cloud IAM; support sessions require approval and can be disabled.",
    "أن مدير السحابة أو مهندس دعم معتمدًا لا يستطيع الوصول أبدًا. يتحكم عميل BYOC في IAM الخاص بسحابته؛ وجلسات الدعم تحتاج موافقة ويمكن تعطيلها.")}</li>
</ul>

<h2>${l("Deployment choices", "خيارات التشغيل")}</h2>
<div class="grid">
<article class="card"><h3>${l("Mizan-managed integrations", "تكاملات يديرها ميزان")}</h3>
<p>${l("Available now. Mizan runs the Hub and the integration provider's cloud deployment. The provider holds credentials; Mizan enforces tenant and tool scoping.",
    "متاح الآن. يشغّل ميزان الـ Hub وتشغيل مزود التكامل السحابي. يحتفظ المزود بالبيانات؛ ويفرض ميزان نطاق المستأجر والأداة.")}</p></article>
<article class="card"><h3>${l("Enterprise BYOC", "BYOC للشركات")}</h3>
<p>${l("Enterprise agreement required. Integration infrastructure runs in your AWS, Google Cloud or Azure account. You own the account and bill; the provider still operates the software and support sessions need your approval.",
    "يتطلب اتفاقية مؤسسية. تعمل بنية التكامل في حساب AWS أو Google Cloud أو Azure الخاص بك. تملك الحساب والفاتورة؛ ويظل المزود يشغّل البرمجيات وجلسات الدعم تحتاج موافقتك.")}</p></article>
<article class="card"><h3>${l("Customer-managed keys", "مفاتيح يديرها العميل")}</h3>
<p>${l("Enterprise agreement required where the provider supports it. Credential decryption moves to a proxy in your cloud; the deployment and runtime do not move.",
    "تتطلب اتفاقية مؤسسية حيث يدعمها المزود. تنتقل عملية فك تشفير البيانات إلى وكيل في سحابتك؛ لكن التشغيل والتنفيذ لا ينتقلان.")}</p></article>
</div>
<p class="note">${l("Availability, pricing dependencies and limitations are returned by", "الإتاحة وتبعيات التسعير والقيود متاحة من")}
<a href="/v1/deployment-options">/v1/deployment-options</a>.
${l("No option is advertised as complete zero-access or air-gapped operation.", "لا يُعلن أي خيار كخصوصية كاملة بلا وصول أو تشغيل معزول تمامًا.")}</p>

<h2>${l("Operator access", "وصول المشغل")}</h2>
<div style="overflow-x:auto"><table><thead><tr>
<th>${l("Can see", "يستطيع رؤية")}</th><th>${l("Cannot see", "لا يستطيع رؤية")}</th>
</tr></thead><tbody><tr>
<td>${l("Account metadata, usage counters, billing state, grant metadata, Glass Box metadata, sanitized error codes and request ids.",
    "بيانات الحساب الوصفية، عدادات الاستخدام، حالة الفوترة، بيانات التصاريح، بيانات Glass Box، رموز الأخطاء المنقّاة ومعرفات الطلبات.")}</td>
<td>${l("Prompts, messages, customer files, tool arguments, tool results, OAuth tokens, provider credentials, request or response bodies.",
    "المطالبات، الرسائل، ملفات العميل، وسائط الأدوات، نتائج الأدوات، رموز OAuth، بيانات المزود، أجسام الطلبات أو الردود.")}</td>
</tr></tbody></table></div>

<h2>${l("Support access", "وصول الدعم")}</h2>
<p>${l("Support cannot grant itself access. A customer creates a grant for a named scope: account metadata, billing, integration status, Glass Box metadata or technical diagnostics. Content scopes are rejected. Every grant expires, can be revoked at any time and every use is recorded.",
    "لا يستطيع الدعم منح نفسه الوصول. ينشئ العميل تصريحًا لنطاق محدد: بيانات الحساب، الفوترة، حالة التكامل، بيانات Glass Box أو التشخيص الفني. وتُرفض نطاقات المحتوى. كل تصريح ينتهي ويمكن إلغاؤه في أي وقت ويُسجل كل استخدام.")}</p>

<h2>${l("Retention", "الاحتفاظ")}</h2>
<ul>
<li>${l("Customer content: not stored.", "محتوى العميل: لا يُخزن.")}</li>
<li>${l("Glass Box metadata: one year.", "بيانات Glass Box: سنة واحدة.")}</li>
<li>${l("Tool receipts (metadata only): 180 days.", "إيصالات الأدوات (بيانات وصفية فقط): 180 يومًا.")}</li>
<li>${l("Support grants: deleted 30 days after expiry; revocation is immediate.", "تصاريح الدعم: تُحذف بعد 30 يومًا من الانتهاء؛ والإلغاء فوري.")}</li>
</ul>
<p class="note">${l("Infrastructure providers keep backups and logs under their own retention. We disclose that rather than claim it does not exist.",
    "يحتفظ مزودو البنية التحتية بالنسخ الاحتياطية والسجلات وفق سياساتهم. نعلن ذلك بدلًا من الادعاء بعدم وجوده.")}</p>
<p><a href="/docs${ar ? "?lang=ar" : ""}">${l("Developer documentation", "توثيق المطورين")}</a></p>
</main>`;
  return layout({
    active: "/sovereignty",
    title: l("Mizan AI Hub sovereignty and privacy", "سيادة وخصوصية ميزان AI Hub"),
    description: l("Customer data sovereignty, operator-blind privacy, Glass Box accountability and deployment choices.",
      "سيادة بيانات العميل، خصوصية عن المشغل، مساءلة Glass Box وخيارات التشغيل."),
    body, baseUrl, language: ar ? "ar" : "en", commercial: true,
  });
}
