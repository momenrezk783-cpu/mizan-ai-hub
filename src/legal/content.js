// Central legal content for every Mizan product.
//
// One canonical Privacy Policy and one canonical Terms of Use are hosted on AI Hub and
// linked from the product sites. Facts here come from the reviewed code and the published
// product pages only. Anything that needs an owner or an Egyptian lawyer is an explicit
// owner-decision block instead of an invented value.
//
// Text is bilingual: Arabic first, English second.

export const LEGAL_VERSION = "2026-12-15";
export const CENTRAL_LEGAL_ORIGIN = "https://ai.mizanconsult.com";
export const LEGAL_CONTACT = "info@mizanconsult.com";
export const LEGAL_PHONE = "+20 128 216 6096";
export const LEGAL_ADDRESS = {
  ar: "الإسكندرية، مصر",
  en: "Alexandria, Egypt",
};

const t = (ar, en) => ({ ar, en });
const p = (ar, en) => ({ type: "p", text: t(ar, en) });
const h3 = (ar, en) => ({ type: "h3", text: t(ar, en) });
const owner = (ar, en) => ({ type: "owner", text: t(ar, en) });
const note = (ar, en) => ({ type: "note", text: t(ar, en) });
const ul = (...items) => ({ type: "ul", items: items.map(([ar, en]) => t(ar, en)) });
const table = (head, rows) => ({
  type: "table",
  head: head.map(([ar, en]) => t(ar, en)),
  rows: rows.map((row) => row.map(([ar, en]) => t(ar, en))),
});
const section = (id, ar, en, blocks) => ({ id, title: t(ar, en), blocks });

/* --------------------------------------------------------------------------- Privacy */

const privacySections = [
  section("who-we-are", "من نحن", "Who we are", [
    p(
      `تشرح هذه السياسة كيف تتعامل Mizan Consult («ميزان»، «نحن») مع البيانات الشخصية عند استخدام منتجاتنا ومواقعنا وواجهاتنا. العنوان المعلن: ${LEGAL_ADDRESS.ar}. للتواصل: ${LEGAL_CONTACT}.`,
      `This policy explains how Mizan Consult ("Mizan", "we") handles personal data when you use our products, websites and APIs. Published address: ${LEGAL_ADDRESS.en}. Contact: ${LEGAL_CONTACT}.`,
    ),
    p(
      "نعمل في بعض الحالات بصفة المتحكم في البيانات، مثل بيانات زوار الموقع والحسابات التي ننشئها بأنفسنا، وفي حالات أخرى بصفة المعالج نيابة عن عميل منشأة وفق اتفاقه وتعليماته. تحديد الصفة لكل منتج وكل عميل مسألة قانونية لم تُحسم بعد.",
      "For some processing we act as the data controller (for example website visitors and accounts we operate ourselves); for other processing we may act as a processor on behalf of a business customer under its agreement and instructions. The exact role per product and per customer has not been finalized.",
    ),
    owner(
      "بيانات الكيان القانوني (السجل التجاري، الرقم الضريبي، حالة VAT، ومن هو بائع الخدمة أو التاجر المسجل) غير متاحة في المستودعات، ويجب أن يحددها المالك ويُنشرها قبل الاعتماد النهائي.",
      "Legal entity details (commercial registration, tax number, VAT status, and who is the seller or merchant of record) are not present in the repositories. The owner must supply and publish them before final adoption.",
    ),
  ]),
  section("scope", "نطاق السياسة والمنتجات", "Scope and products", [
    p(
      "تنطبق هذه السياسة على Mizan Voice، وMizan AI Hub، وMizan AI Management OS («Mizan OS»)، وعلى موقعي mizanconsult.com وai.mizanconsult.com وما يرتبط بهما من حسابات وواجهات.",
      "This policy applies to Mizan Voice, Mizan AI Hub and Mizan AI Management OS (\"Mizan OS\"), and to mizanconsult.com and ai.mizanconsult.com with their accounts and APIs.",
    ),
    ul(
      ["Mizan Voice: مساعد صوتي للأعمال، ومساحة عمل، واشتراكات، وقنوات رسائل وتكاملات. خدمة قائمة تعمل حاليًا.",
        "Mizan Voice: a business voice assistant, workspace, subscriptions, messaging channels and integrations. It is an existing operating service."],
      ["Mizan AI Hub: واجهة نماذج مُدارة متوافقة مع OpenAI، وحسابات ومفاتيح ومحفظة وكتالوج وسوق ومهام مجانية ولوحة تشغيل. متاح حاليًا بوصول مبكر، وتتوقف الخدمات التجارية على الحالة المعلنة.",
        "Mizan AI Hub: a managed OpenAI-compatible model API with accounts, keys, a wallet, a catalog, a marketplace, free models and an operator console. It is in early access, and commercial availability depends on the published service status."],
      ["Mizan OS: المستودع الحالي مواصفات فقط (عقود OpenAPI ومخططات JSON ومرجع واحد). لا يوجد تشغيل أو قاعدة بيانات أو واجهة عميل تعمل اليوم، ولا تُجمع بيانات شخصية بواسطة Mizan OS في الوقت الحاضر. إذا أُطلق المنتج، فستنطبق عليه هذه السياسة وتُضاف تفاصيله قبل التشغيل.",
        "Mizan OS: the repository is specification-only today (an OpenAPI contract, JSON Schemas and one reference predicate). No runtime, database or customer UI is operated, and Mizan OS collects no personal data today. If the product launches, this policy will apply and its details must be completed before operation."],
    ),
    p(
      "إذا كان لديك اتفاق مع ميزان لمنشأتك، فإن ذلك الاتفاق يحكم بيانات المنشأة عند التعارض مع هذه السياسة. لا تنطبق السياسة على مواقع أو خدمات الأطراف الثالثة التي تصل إليها من خلال تكاملاتنا.",
      "If your business has an agreement with Mizan, that agreement governs business data where it differs from this policy. This policy does not apply to third-party sites or services you reach through our integrations.",
    ),
  ]),
  section("data", "البيانات التي نعالجها", "Data we process", [
    p(
      "تعتمد البيانات على المنتج وطريقة استخدامك له. نجمع الفئات التالية:",
      "What we process depends on the product and how you use it. We process the following categories:",
    ),
    h3("الهوية والحساب", "Identity and account"),
    ul(
      ["عند تسجيل الدخول عبر Google (في AI Hub، أو عبر المصادقة المركزية في Voice)، نستقبل معرف الحساب الثابت (sub) والبريد الإلكتروني وحالة التحقق والاسم الظاهر والصورة الشخصية إن وُجدت، ونحفظها في حساب ميزان. لا نستلم كلمة مرور Google ولا رموز وصول Google أو تجديدها.",
        "When you sign in with Google (in AI Hub, or through central authentication in Voice), we receive the stable account identifier (sub), email, verification state, display name and picture if present, and store them in your Mizan account. We never receive your Google password or Google access or refresh tokens."],
      ["في Voice، عند التسجيل بالبريد، نحفظ البريد الإلكتروني وتجزئة كلمة المرور والاسم الظاهر وبيانات المنشأة، ونرسل رابط تحقق بالبريد.",
        "In Voice, when you register by email, we store the email, password hash, display name and organization details, and send a verification link by email."],
      ["نحفظ بيانات المستأجر والعضوية والأدوار والصلاحيات وجلسات الدخول المُجزأة وأكواد الدخول أحادية الاستخدام وأحداث المصادقة المنقّاة.",
        "We store tenant, membership, role and access records, hashed sessions, single-use sign-in codes and sanitized authentication events."],
      ["مفاتيح API تُحفظ كبادئة وتجزئة مع اسم ونمط وتواريخ، ولا يُحفظ المفتاح الكامل بعد عرضه مرة واحدة.",
        "API keys are stored as a prefix and hash with a label, mode and timestamps. The full key is not stored after it is shown once."],
    ),
    h3("المحتوى والطلبات", "Content and requests"),
    ul(
      ["في AI Hub، تُعالج المطالبات والرسائل ووسائط الأدوات ونتائجها والملفات أثناء الطلب في الذاكرة، ولا تُكتب في قاعدة بيانات ميزان وفق التصميم الموثق والمختبر. يستلمها مزود النموذج لإنتاج الإجابة.",
        "In AI Hub, prompts, messages, tool arguments and results, and files are processed in memory while a request runs; they are not written to Mizan's database under the documented and tested design. The model provider receives them to produce the answer."],
      ["يحفظ AI Hub بيانات استخدام وصفية: الرموز، وزمن الاستجابة، والحالة، ومعرف الطلب، والمستأجر، والمفتاح، والفترة.",
        "AI Hub stores usage metadata: tokens, latency, status, request id, tenant, key and period."],
      ["في Voice، لا يُحفظ ملف تسجيل صوتي للمتصل في تخزين التطبيق. تُحفظ نصوص المحادثات بعد التنقيح وسجلات المكالمات والجلسات، ومحتوى قنوات الرسائل المتصلة، ومحتوى الدعم، وحقول التواصل (الاسم والهاتف والبريد) مشفرة. بعض نصوص المحادثات وبريد الحساب وبيانات التسجيل تُحفظ دون تشفير على مستوى الحقل، وهذه ثغرة معروفة موثقة.",
        "In Voice, caller audio is not stored as a recording file in application storage. Redacted conversation transcripts, call and session records, connected-channel messages, support content and contact fields (name, phone, email) are stored; contact fields are encrypted. Some chat bodies, the account email and registration data are stored without field-level encryption, which is a documented, known gap."],
      ["عند إرسال طلب دعم في AI Hub، يُحفظ موضوع الرسالة ونصها في سجل المهام التجارية.",
        "When you send a support request in AI Hub, the subject and message text are stored in the commercial job record."],
      ["عند تشغيل Website Intelligence، يُحفظ عنوان الموقع المستهدف ونتائج الفحص والأدلة والملفات الناتجة.",
        "When Website Intelligence runs, the target website address, findings, evidence and generated artifacts are stored."],
    ),
    h3("التواصل والطلبات والقوائم البريدية", "Contact, enquiries and leads"),
    p(
      "عند إرسال نموذج تواصل أو طلب عرض سعر أو طلب وصول مبكر، نحفظ الاسم والبريد الإلكتروني والهاتف إن أُدخل واسم المنشأة والموقع ووصف الطلب ونوع الاهتمام واللغة.",
      "When you send a contact form, quote request or early-access request, we store the name, email, phone if provided, company, website, request description, interest and language.",
    ),
    h3("بيانات تقنية وأمنية", "Technical and security data"),
    ul(
      ["نستخدم عنوان IP لتحديد المعدل ومكافحة الإساءة. بعض مفاتيح التحديد تحفظ عنوان IP كما هو على مسارات محددة، وبعضها يستخدم بريدًا أو عنوانًا مُجزأً.",
        "We use IP addresses for rate limiting and abuse prevention. Some rate keys store the address as-is on specific routes; others use a hashed email or hashed address."],
      ["ملفات ارتباط الجلسة ضرورية للدخول: __Host-mizan-hub في AI Hub (Secure وHttpOnly وSameSite=Lax)، وملف جلسة لبوابة Voice. لا نضيف أدوات تتبع إعلاني إلى الصفحات الموصوفة هنا.",
        "Session cookies are used for sign-in: __Host-mizan-hub in AI Hub (Secure, HttpOnly, SameSite=Lax) and a portal session cookie in Voice. No advertising trackers are added to the pages described here."],
      ["في واجهة AI Hub، يُحفظ مفتاح API في sessionStorage للتبويب الحالي فقط. في Voice، قد يحفظ المتصفح حالة إتمام الجولة التعريفية في التخزين المحلي.",
        "In the AI Hub console, the API key is kept in sessionStorage for the current tab only. In Voice, the browser may keep an onboarding-completed flag in local storage."],
    ),
    h3("المدفوعات", "Payments"),
    p(
      "نحفظ بيانات المحفظة والسجل المالي والطلبات والفواتير ومراجع الدفع وحالة الاسترداد. تتم بيانات البطاقة لدى Paymob أو XPay؛ نحفظ مراجع الدفع ونتيجتها، لا بيانات البطاقة الكاملة.",
      "We store wallet balances, the credit ledger, orders, invoices, payment references and refund state. Card details are handled by Paymob or XPay; we store payment references and outcomes, not full card data.",
    ),
    p(
      "لا نطلب عمدًا بيانات صحية أو أسرارًا أو مستندات حساسة في نماذج التواصل. إذا أرسلتها بنفسك فأنت مسؤول عن ذلك، وننصح بعدم إرسالها.",
      "We do not intentionally ask for health data, secrets or sensitive documents in contact forms. If you send them, you are responsible for that choice, and we advise against it.",
    ),
  ]),
  section("purposes", "لماذا نعالج البيانات", "Why we process data", [
    ul(
      ["تقديم المنتجات والخدمات وتشغيل المساعد والواجهات والحسابات.",
        "To provide the products and operate the assistant, APIs and accounts."],
      ["التحقق من الهوية وإدارة الجلسات وإصدار المفاتيح والصلاحيات.",
        "To authenticate you, manage sessions and issue keys and entitlements."],
      ["قياس الاستخدام والفوترة وإدارة الرصيد والاشتراكات والفواتير والاسترداد.",
        "To meter usage, bill, and manage credits, subscriptions, invoices and refunds."],
      ["تأمين الأنظمة ومنع الاحتيال والإساءة وتحديد المعدل والتحقيق في الحوادث.",
        "To secure the systems, prevent fraud and abuse, rate-limit and investigate incidents."],
      ["تقديم الدعم والرد على الطلبات والشكاوى.",
        "To provide support and answer requests and complaints."],
      ["الوفاء بالالتزامات القانونية والمحاسبية والدفاع عن الحقوق القانونية.",
        "To meet legal and accounting obligations and defend legal claims."],
      ["التواصل معك بشأن الخدمة أو التغييرات الجوهرية.",
        "To communicate with you about the service or material changes."],
    ),
    p(
      "لا تتضمن الصفحات الموصوفة هنا أدوات تتبع إعلاني أو بيع بيانات لأغراض تسويقية. قد تعالج خدمات المزودين البيانات وفق شروطهم كما هو موضح أدناه.",
      "The pages described here contain no advertising trackers or data sales for marketing. Provider services may process data under their own terms as described below.",
    ),
    owner(
      "هل تُستخدم مدخلات العملاء أو مخرجاتها في تدريب أي نموذج؟ لا تحدد الوثائق الحالية ذلك، ويجب أن يقرر المالك ويُنشر موقف واضح، مع مراجعة شروط كل مزود نموذج.",
      "Whether customer inputs or outputs are used to train any model is not established by the current documents. The owner must decide and publish a clear position, after reviewing each model provider's terms.",
    ),
  ]),
  section("legal-bases", "الأساس القانوني", "Legal bases", [
    p(
      "نعالج البيانات قدر الحاجة لتنفيذ عقدك معنا أو خطوات ما قبل التعاقد، ولمصالحنا المشروعة في تأمين الخدمة ومنع الإساءة، وللامتثال لالتزام قانوني، وبموافقتك حيث يقتضي القانون ذلك.",
      "We process data where needed to perform your contract with us or pre-contract steps, for our legitimate interests in securing the service and preventing abuse, to comply with a legal obligation, and with your consent where the law requires it.",
    ),
    owner(
      "تصنيف الأسس القانونية وفق قانون حماية البيانات الشخصية المصري رقم 151 لسنة 2020، وسريان اللائحة التنفيذية، والمتطلبات الخاصة بالبيانات الحساسة، تحتاج مراجعة محامٍ مصري مؤهل. هذه الوثيقة لا تدعي استكمال تقييم قانوني.",
      "Mapping these bases to Egypt's Personal Data Protection Law (151/2020), the status of its executive regulations and the special requirements for sensitive data need review by an Egyptian-qualified lawyer. This document does not claim a completed legal assessment.",
    ),
  ]),
  section("ai", "الذكاء الاصطناعي ومزودو النماذج", "AI and model providers", [
    p(
      "عند استخدام واجهة AI Hub، يُرسل نص الطلب إلى النموذج المحدد عبر Cloudflare Workers AI أو OpenRouter أو مزود متوافق وفق إعداد النشر. لا يحفظ AI Hub النص في قاعدة بياناته، لكن مزود النموذج يعالجه وفق شروطه وسياساته.",
      "When you use the AI Hub API, your request text is sent to the selected model through Cloudflare Workers AI, OpenRouter or a compatible upstream depending on deployment configuration. AI Hub does not write the text to its database, but the model provider processes it under its own terms and policies.",
    ),
    p(
      "نماذج Free Models تمر عبر OpenRouter، وقد تختلف سياسات الاحتفاظ والتدريب لدى المزودين المشغّلين لها. لا ترسل إلى النماذج المجانية بيانات سرية أو حساسة لا تسمح شروط مزودها بمعالجتها.",
      "Free Models route through OpenRouter, and the retention and training policies of the providers running them can differ. Do not send confidential or sensitive data to free models unless their provider's terms permit it.",
    ),
    p(
      "في Voice، يُعالج صوت المكالمة عبر Deepgram للتعرف على الكلام، ويُستخدم نموذج لغوي (Workers AI افتراضيًا، أو OpenRouter عند تفعيله)، ثم يُولّد الصوت عبر Gradium أو Google أو ElevenLabs حسب الإعداد. وقد يُستخدم Langfuse لمراقبة التشغيل.",
      "In Voice, caller audio is processed by Deepgram for speech recognition, a language model (Workers AI by default, or OpenRouter when enabled) generates the reply, and speech is generated by Gradium, Google or ElevenLabs depending on configuration. Langfuse may be used for operational tracing.",
    ),
    p(
      "قد تكون مخرجات النماذج غير دقيقة أو غير مكتملة، ولا تشكل نصيحة طبية أو قانونية أو مالية. راجع المخرجات قبل الاعتماد عليها في قرار مهم.",
      "Model output can be inaccurate or incomplete and is not medical, legal or financial advice. Review it before relying on it for a significant decision.",
    ),
  ]),
  section("sharing", "المشاركة والمزودون", "Sharing and providers", [
    p(
      "نشارك البيانات مع مزودي الخدمة بالقدر اللازم لتشغيل المنتجات، ومع منشأتك إذا كان حسابك تابعًا لها، وعند الاقتضاء مع الجهات القانونية أو الاستشارية، أو في سياق نقل النشاط وفق القانون. يوضح الجدول المزودين المثبتين في المستودعات، ويمكن أن تختلف التفعيلات حسب النشر.",
      "We share data with service providers as needed to operate the products, with your organization if your account belongs to it, and where appropriate with legal or professional advisers, or in a business transfer permitted by law. The table lists providers found in the repositories; what is enabled can differ by deployment.",
    ),
    table(
      [["المزود", "Provider"], ["الغرض والبيانات", "Purpose and data"], ["الحالة", "Status"]],
      [
        [["Cloudflare", "Cloudflare"], ["الاستضافة وقاعدة D1 والتخزين والطوابير وDurable Objects وR2 الاختياري ونماذج Workers AI", "Hosting, D1, storage, queues, Durable Objects, optional R2 and Workers AI models"], ["مستخدم", "Used"]],
        [["Google", "Google"], ["تسجيل الدخول الموحد؛ حسابات Google المتصلة عبر التكاملات؛ توليد الصوت الاحتياطي", "Central sign-in; connected Google accounts via integrations; fallback speech synthesis"], ["مستخدم/حسب الإعداد", "Used / per configuration"]],
        [["OpenRouter ومزودو النماذج المتصلون", "OpenRouter and upstream model providers"], ["توجيه الطلبات والنماذج المجانية؛ النصوص والردود", "Request routing and free models; prompts and responses"], ["حسب الإعداد", "Per configuration"]],
        [["Deepgram", "Deepgram"], ["التعرف على الكلام في Voice؛ صوت المتصل", "Speech recognition in Voice; caller audio"], ["مستخدم في Voice", "Used in Voice"]],
        [["Gradium", "Gradium"], ["توليد الصوت في Voice؛ نص الرد", "Speech synthesis in Voice; reply text"], ["مستخدم (TTS_PROVIDER=gradium)", "Used (TTS_PROVIDER=gradium)"]],
        [["ElevenLabs", "ElevenLabs"], ["توليد الصوت البديل؛ نص الرد", "Alternative speech synthesis; reply text"], ["معطّل في الإعداد الحالي", "Disabled in current configuration"]],
        [["Zoho", "Zoho"], ["البريد والتحقق والفواتير وCRM وDesk والحجوزات والفوترة؛ محتوى البريد وبيانات العميل والفوترة", "Mail, verification, invoices, CRM, Desk, Bookings and Billing; email content, customer and billing details"], ["حسب الإعداد", "Per configuration"]],
        [["Composio", "Composio"], ["حسابات التكامل وOAuth وتنفيذ الأدوات؛ وسائط الأدوات ونتائجها وبيانات الاتصال", "Integration accounts, OAuth and tool execution; tool arguments, results and connection metadata"], ["اختياري", "Optional"]],
        [["Meta وTelegram", "Meta and Telegram"], ["قنوات Messenger وWhatsApp وTelegram؛ محتوى الرسائل", "Messenger, WhatsApp and Telegram channels; message content"], ["عند ربط القناة", "When a channel is connected"]],
        [["Cal.com", "Cal.com"], ["الحجز عند تفعيل التكامل؛ بيانات الموعد والتواصل", "Booking when enabled; appointment and contact details"], ["عند التفعيل", "When enabled"]],
        [["Paymob وXPay", "Paymob and XPay"], ["الدفع والاسترداد؛ المبلغ وبيانات الفوترة ومراجع الدفع", "Payments and refunds; amount, billing details and payment references"], ["عند تفعيل الدفع", "When payments are enabled"]],
        [["Langfuse", "Langfuse"], ["تتبع ومراقبة تشغيل Voice؛ بيانات وصفية ومدخلات ومخرجات المراقبة وفق إعداده", "Operational tracing for Voice; metadata and trace input/output according to its configuration"], ["مستخدم في Voice", "Used in Voice"]],
      ],
    ),
    p(
      "قد يستخدم هؤلاء المزودون معالجين فرعيين وفق شروطهم. لا تملك ميزان تعهدًا بصفتهم أو بمواقع معالجتهم."
      , "Those providers may use subprocessors under their own terms. Mizan does not promise their identity or processing locations."
    ),
    p(
      "قد يصل موظفو ميزان المصرح لهم إلى بيانات الحساب والبيانات التشغيلية لأغراض الدعم والتشغيل. توجد تصاريح دعم ينشئها العميل، محددة النطاق وتنتهي ويمكن إلغاؤها، لكنها لا تحكم كل مسارات الإدارة في AI Hub؛ رمز إداري مشترك واحد يحكم تلك المسارات حاليًا. هذا قيد معلن، ولا ندعي بسببه حجبًا كاملًا للوصول.",
      "Authorized Mizan staff may access account and operational data for support and operations. Customer-created support grants are scoped, expiring and revocable, but they do not govern every AI Hub admin route; a single shared admin token governs those routes today. This is a disclosed limitation, not a claim of complete operator blindness.",
    ),
  ]),
  section("transfers", "النقل خارج مصر", "International transfers", [
    p(
      "يقدم مزودون مثل Cloudflare وGoogle وZoho وComposio وOpenRouter وDeepgram وGradium خدمات عالمية، وقد تُعالج البيانات خارج مصر. يذكر موقع Voice ذلك صراحة، ولا يدعي أن المعالجة كلها داخل مصر.",
      "Providers such as Cloudflare, Google, Zoho, Composio, OpenRouter, Deepgram and Gradium run global services, so data may be processed outside Egypt. The Voice site states this explicitly and does not claim that all processing happens in Egypt.",
    ),
    owner(
      "آلية النقل القانونية (ترخيص أو موافقة أو قرار كفاية أو ضمانات تعاقدية)، واتفاقيات معالجة البيانات، وبنود التعاقد القياسية، وقائمة المعالجين الفرعيين غير موثقة في المستودعات. هذه قرارات مالك ومستشار قانوني مطلوبة قبل التوسع التجاري.",
      "The lawful transfer mechanism (license, consent, adequacy decision or contractual safeguards), data-processing agreements, standard contractual clauses and a subprocessor list are not documented in the repositories. These are owner and legal decisions required before commercial expansion.",
    ),
    owner(
      "موقع تخزين قاعدة D1 والنسخ الاحتياطية ومدة الاحتفاظ بها غير متحققين من المستودع، ويجب الحصول على تأكيد مكتوب من مزود البنية.",
      "The storage location and retention of D1 data and backups are not verifiable from the repository and require written confirmation from the infrastructure provider.",
    ),
  ]),
  section("retention", "الاحتفاظ", "Retention", [
    p(
      "نحتفظ بالبيانات للمدة اللازمة لتقديم الخدمة والوفاء بالالتزامات القانونية والمحاسبية. الجدول التالي يوضح ما هو منفذ فعليًا وما لا يزال غير محدد:",
      "We keep data for as long as needed to provide the service and meet legal and accounting obligations. The table shows what is actually enforced today and what is still undecided:",
    ),
    table(
      [["البيانات", "Data"], ["المدة", "Period"], ["الحالة", "Status"]],
      [
        [["مطالبات ورسائل ووسائط ونتائج الأدوات والملفات في AI Hub", "AI Hub prompts, messages, tool arguments/results and files"], ["لا تُحفظ في قاعدة بيانات ميزان؛ معالجة في الذاكرة", "Not stored in Mizan's database; processed in memory"], ["منفذ وموثق", "Implemented and documented"]],
        [["أحداث Glass Box في AI Hub", "AI Hub Glass Box events"], ["365 يومًا", "365 days"], ["تنظيف منفذ", "Purge implemented"]],
        [["إيصالات أدوات AI Hub (بيانات وصفية)", "AI Hub tool receipts (metadata)"], ["180 يومًا", "180 days"], ["تنظيف منفذ", "Purge implemented"]],
        [["تصاريح الدعم", "Support grants"], ["تُحذف بعد 30 يومًا من الانتهاء؛ الإلغاء فوري", "Deleted 30 days after expiry; revocation immediate"], ["منفذ", "Implemented"]],
        [["جلسات وتحديات الدخول ونوافذ المعدل", "Sessions, sign-in challenges and rate windows"], ["حتى الانتهاء ثم تسوية", "Until expiry, then reconciliation"], ["منفذ", "Implemented"]],
        [["نصوص محادثات Voice وجداول رسائل محددة", "Voice chat transcripts and selected message tables"], ["180 يومًا افتراضيًا، قابلًا للضبط 7–3650 يومًا", "180 days by default, configurable 7–3650"], ["منفذ لـ support_messages وvoice_chat_messages وmessenger_inbox وcustomer_messages المنتهية", "Implemented for support_messages, voice_chat_messages, messenger_inbox and terminal customer_messages"]],
        [["محادثات Messenger الشخصية", "Personal Messenger turns"], ["30 يومًا", "30 days"], ["منفذ", "Implemented"]],
        [["أرشيف TTS الاختياري", "Optional TTS archive"], ["7 أيام", "7 days"], ["عند التفعيل", "When enabled"]],
        [["whatsapp_inbox", "whatsapp_inbox"], ["غير مشمول في التنظيف الحالي", "Not included in the current purge"], ["ثغرة معروفة", "Known gap"]],
        [["سجل المكالمات وجلساتها وحقول التواصل المشفرة وبيانات التسجيل", "Call history and sessions, encrypted contact fields and registration data"], ["لا توجد مدة تنظيف موثقة", "No documented purge period"], ["قرار مالك مطلوب", "Owner decision required"]],
        [["تذاكر الدعم والطلبات المحتملة وفحوص المواقع وحالات وأكواد وأحداث المصادقة المركزية في AI Hub", "AI Hub support tickets, leads, website scans and central auth states, codes and events"], ["لا يوجد تنظيف تلقائي موثق", "No documented automatic purge"], ["قرار مالك مطلوب", "Owner decision required"]],
        [["بيانات الحساب والفوترة والسجلات المحاسبية", "Account, billing and accounting records"], ["غير محددة", "Not defined"], ["قرار مالك ومستشار قانوني مطلوب", "Owner and legal decision required"]],
        [["النسخ الاحتياطية والسجلات لدى المزودين", "Provider backups and logs"], ["وفق سياسة كل مزود", "Per provider policy"], ["غير متحقق", "Not verified"]],
      ],
    ),
    p(
      "قد تطول المدة الفعلية بسبب النسخ الاحتياطية أو الالتزامات القانونية. لا يوجد حاليًا تطبيق معلن لحجز البيانات قانونيًا أو لتجاوز مدة الاحتفاظ لكل منشأة.",
      "Actual retention can be longer because of backups or legal obligations. No legal-hold or per-tenant retention override is currently documented as implemented.",
    ),
  ]),
  section("deletion", "الحذف والتصدير", "Deletion and export", [
    p(
      "لا توجد حاليًا وظيفة ذاتية لحذف الحساب أو تصدير البيانات في Voice أو AI Hub. أرسل طلب الاطلاع أو التصحيح أو الحذف أو التصدير إلى info@mizanconsult.com بعنوان «Privacy & Data Protection Request». نتحقق من هويتك ونعالج الطلب وفق القيود القانونية والتعاقدية، وقد نطلب معلومات إضافية.",
      "There is currently no self-service account deletion or data export in Voice or AI Hub. Send an access, correction, deletion or export request to info@mizanconsult.com with the subject \"Privacy & Data Protection Request\". We verify your identity, handle the request subject to legal and contractual limits, and may ask for more information.",
    ),
    ul(
      ["يمكنك إلغاء مفاتيح API وإنهاء جلسات الدخول من الحساب.",
        "You can revoke API keys and end sign-in sessions from your account."],
      ["لإلغاء تكامل، ألغِه من المزود ومن ميزان معًا؛ إلغاء أحدهما لا يزيل الآخر.",
        "To remove an integration, revoke it at the provider and at Mizan; one revocation does not remove the other."],
      ["يمكنك إلغاء تصاريح الدعم التي أنشأتها.",
        "You can revoke support grants you created."],
    ),
    owner(
      "إجراء الحذف والتصدير، والمدة المعلنة للاستجابة، والبيانات المستثناة بحكم القانون، ومصير النسخ الاحتياطية، تحتاج قرار المالك وتوثيقًا قبل النشر التجاري.",
      "The deletion and export procedure, the published response time, data exempted by law and the fate of backups require an owner decision and documentation before commercial publication.",
    ),
  ]),
  section("rights", "حقوقك", "Your rights", [
    p(
      "وفق القانون المنطبق، بما فيه قانون حماية البيانات الشخصية المصري رقم 151 لسنة 2020 حيث ينطبق، قد يكون لك الحق في:",
      "Under applicable law, including Egypt's Personal Data Protection Law 151/2020 where it applies, you may have the right to:",
    ),
    ul(
      ["معرفة أغراض المعالجة والأساس القانوني والجهات التي تُشارك معها البيانات.",
        "Know the purposes and legal basis of processing and the parties data is shared with."],
      ["الوصول إلى بياناتك والصفحة التي تحفظها النظم حاليًا.",
        "Access your data and obtain a copy where systems support it."],
      ["تصحيح البيانات غير الدقيقة أو غير المكتملة.",
        "Correct inaccurate or incomplete data."],
      ["حذف البيانات أو تقييد معالجتها أو الاعتراض عليها حيث يسمح القانون.",
        "Erase data, restrict processing or object, where the law allows."],
      ["سحب موافقتك دون أثر رجعي على المعالجة قبلها.",
        "Withdraw consent without affecting prior lawful processing."],
      ["تقديم شكوى إلى الجهة الرقابية المختصة، مثل المركز المصري لحماية البيانات الشخصية (PDPC) أو الجهة التي تخلفه.",
        "Complain to the competent regulator, such as the Egyptian Personal Data Protection Center (PDPC) or its successor."],
    ),
    p(
      "لممارسة هذه الحقوق راسلنا على info@mizanconsult.com. إذا كانت منشأتك هي التي أنشأت حسابك وتحكم بياناتك، فتواصل معها أولًا ونحن نساعدها وفق الاتفاق. لا تُشترط رسوم، لكن ممارسة بعض الحقوق محدودة بالاستثناءات القانونية وحقوق الآخرين.",
      "To exercise these rights, contact info@mizanconsult.com. If your organization operates your account and controls your data, contact it first; we assist it under its agreement. No fee is currently stated, but rights may be limited by legal exceptions and the rights of others.",
    ),
    owner(
      "مدة الاستجابة، وآلية التحقق من الهوية، وتعيين مسؤول حماية بيانات أو ممثل محلي، غير محددة في هذه الوثيقة وتحتاج قرارًا قانونيًا ومالكيًا.",
      "The response period, identity-verification method and whether a data protection officer or local representative is required are not fixed here and need legal and owner decisions.",
    ),
  ]),
  section("security", "الأمان", "Security", [
    p(
      "تشمل الضوابط المنفذة: HTTPS، وتجزئة مفاتيح API والجلسات، وعزل المستأجرين، وتشفير حقول التواصل في Voice، وتصاريح دعم محددة النطاق وقابلة للإلغاء، وتنقية رسائل الأخطاء قبل عرضها.",
      "Implemented controls include HTTPS, hashed API keys and sessions, tenant isolation, encrypted contact fields in Voice, scoped and revocable support grants, and sanitized error messages.",
    ),
    p(
      "لا نعد بأمان مطلق. من القيود المعروفة: رمز إداري مشترك واحد في AI Hub، ومفتاح تشفير ثابت دون دوران موثق في Voice، وحفظ بعض نصوص المحادثات دون تشفير على مستوى الحقل، وعدم التحقق من فرض MFA على كل الحسابات. لا تحمل هذه الصفحة شهادة ISO أو SOC 2 أو اعتمادًا مماثلًا.",
      "We do not promise perfect security. Known limitations include the single shared admin token in AI Hub, a static encryption key without documented rotation in Voice, some chat bodies stored without field-level encryption, and no verified mandatory MFA on every account. This page claims no ISO, SOC 2 or similar certification.",
    ),
    owner(
      "إجراء الإخطار عن الخروقات والمدة، وتدوير المفاتيح، وفصل أدوار المسؤولين، وفرض MFA، تحتاج قرارًا وتنفيذًا. نعلن هنا أن هذا الإجراء غير موثق بدلًا من ادعائه.",
      "The breach-notification procedure and timing, key rotation, admin role separation and MFA enforcement need decisions and implementation. We disclose that no such procedure is documented rather than claim one.",
    ),
  ]),
  section("cookies", "ملفات الارتباط والتخزين المحلي", "Cookies and browser storage", [
    ul(
      ["AI Hub: ملف جلسة ضروري __Host-mizan-hub، وملف جلسة أقدم في مسار الحساب. تُستخدم للدخول والأمان فقط.",
        "AI Hub: an essential __Host-mizan-hub session cookie and a legacy account-path session cookie. They are used only for sign-in and security."],
      ["Voice: ملف جلسة لبوابة الحساب، وحالة الجولة التعريفية في التخزين المحلي عند الاقتضاء.",
        "Voice: a portal account session cookie and an onboarding flag in local storage where applicable."],
      ["واجهة AI Hub تحفظ مفتاح API في sessionStorage للتبويب الحالي فقط؛ لا يبقى بعد إغلاق التبويب.",
        "The AI Hub console keeps the API key in sessionStorage for the current tab only; it does not persist after the tab closes."],
      ["Google قد يضع ملفات ارتباط على نطاقه عند تسجيل الدخول. صفحات الدفع والتكاملات الخارجية تخضع لسياسات مزوديها.",
        "Google may set cookies on its own domain during sign-in. Payment and external integration pages are governed by their providers' policies."],
    ),
    p(
      "لا تستخدم الصفحات الموصوفة هنا ملفات ارتباط تحليلية أو إعلانية من ميزان. قد تختلف التكاملات الخارجية عند فتحها.",
      "The pages described here set no Mizan analytics or advertising cookies. External integrations you open may differ.",
    ),
    owner(
      "هل يلزم إشعار أو موافقة لملفات الارتباط بموجب القانون المصري؟ مراجعة قانونية مطلوبة، خصوصًا مع ملفات الأطراف الثالثة في تدفقات الدفع والتكامل.",
      "Whether a cookie notice or consent is required under Egyptian law needs legal review, particularly for third-party cookies in payment and integration flows.",
    ),
  ]),
  section("children", "الأطفال", "Children", [
    p(
      "خدماتنا موجهة للاستخدام المهني والتجاري ولا تستهدف الأطفال. لا توجد آلية موثقة للتحقق من العمر أو موافقة ولي الأمر. إذا علمت أن طفلًا أرسل بيانات دون موافقة مناسبة، راسلنا على info@mizanconsult.com.",
      "Our services are intended for professional and business use and are not directed at children. No age-verification or parental-consent mechanism is documented. If you believe a child sent data without appropriate consent, contact info@mizanconsult.com.",
    ),
    owner(
      "الحد الأدنى للعمر، وسياسة الأطفال، وموافقة ولي الأمر، تحتاج قرارًا قانونيًا ومالكيًا.",
      "The minimum age, children's policy and parental-consent approach need legal and owner decisions.",
    ),
  ]),
  section("sensitive", "البيانات الحساسة", "Sensitive data", [
    p(
      "يعامل قانون حماية البيانات المصري بيانات الصحة وغيرها كبيانات حساسة تتطلب أساسًا وضوابط أشد، وقد تتطلب تصريحًا مسبقًا. Voice قد يُستخدم في سياقات طبية أو عيادات؛ لا تذكر بيانات صحية بصوتك أو في النماذج، ولا تعتمد على مخرجات المساعد كتشخيص أو وصف دوائي أو ضمان طبي.",
      "Egyptian data protection law treats health and similar data as sensitive, requiring a stricter basis and controls and possibly prior authorization. Voice may be used in medical or clinic settings; do not speak health data or enter it in forms, and do not rely on the assistant's output as diagnosis, prescription or medical assurance.",
    ),
    owner(
      "هل ستخدم ميزان بيانات صحية أو قطاعات منظّمة؟ وهل لديها الأساس القانوني والتصريح المطلوب؟ هذه مسألة قانونية يجب حسمها قبل تقديم الخدمة لهذه الحالات.",
      "Whether Mizan will serve health data or regulated sectors, and whether it has the required legal basis and authorization, is a legal question that must be resolved before those uses are offered.",
    ),
  ]),
  section("changes", "التغييرات على السياسة", "Changes to this policy", [
    p(
      "قد نحدّث هذه السياسة. تظهر النسخة والتاريخ على الصفحة، وتسري النسخة المنشورة من تاريخها. إذا كان التغيير جوهريًا، سنعلنه عبر الموقع أو البريد الإلكتروني عندما يقتضي ذلك القانون أو المنطق التشغيلي.",
      "We may update this policy. The version and date appear on the page, and the published version applies from its date. If a change is material, we will announce it on the site or by email where the law or good practice requires it.",
    ),
  ]),
  section("contact", "التواصل والشكاوى", "Contact and complaints", [
    p(
      `لأسئلة الخصوصية أو ممارسة الحقوق: ${LEGAL_CONTACT}، بعنوان «Privacy & Data Protection Request». الهاتف: ${LEGAL_PHONE}. العنوان: ${LEGAL_ADDRESS.ar}. يمكنك أيضًا تقديم شكوى إلى الجهة الرقابية المختصة في مصر.`,
      `For privacy questions or rights requests: ${LEGAL_CONTACT}, subject "Privacy & Data Protection Request". Phone: ${LEGAL_PHONE}. Address: ${LEGAL_ADDRESS.en}. You may also complain to the competent regulator in Egypt.`,
    ),
    p(
      "هذه الوثيقة لا تتضمن شهادة امتثال أو ادعاء استكمال تراخيص لم يتم التحقق منها.",
      "This document contains no compliance certification or claim of completed licensing that has not been verified.",
    ),
    note(
      "البنود المعلّمة «قرار مالك مطلوب» هي معلومات غير محسومة في المستودعات أو تحتاج مراجعة قانونية. نُشرت هنا صراحة بدلًا من اختراع قيمة لها.",
      "Blocks marked \"Owner decision required\" are points not settled in the repositories or needing legal review. They are published explicitly rather than filled with an invented value.",
    ),
  ]),
];

/* ----------------------------------------------------------------------------- Terms */

const termsSections = [
  section("who-we-are", "الجهة مقدمة الخدمة والنطاق", "Provider and scope", [
    p(
      `تُقدم الخدمات المنصوص عليها هنا من Mizan Consult («ميزان»، «نحن»)، ${LEGAL_ADDRESS.ar}. للتواصل: ${LEGAL_CONTACT}، هاتف ${LEGAL_PHONE}.`,
      `The services described here are provided by Mizan Consult ("Mizan", "we"), ${LEGAL_ADDRESS.en}. Contact: ${LEGAL_CONTACT}, phone ${LEGAL_PHONE}.`,
    ),
    p(
      "تنظم هذه الشروط استخدامك لموقع Mizan Voice وMizan AI Hub وواجهات API وما يرتبط بها. إذا وُجد اتفاق موقّع بينك وبين ميزان، يحكم ذلك الاتفاق عند التعارض.",
      "These terms govern your use of the Mizan Voice and Mizan AI Hub websites, APIs and related services. If you have a signed agreement with Mizan, that agreement governs where it conflicts.",
    ),
    owner(
      "بيانات الكيان القانوني والتسجيل التجاري والرقم الضريبي وحالة VAT وصفة البائع أو التاجر المسجل غير متاحة في المستودعات، ويجب استكمالها قبل الاعتماد النهائي.",
      "Legal entity, commercial registration, tax number, VAT status and seller or merchant-of-record details are not in the repositories and must be completed before final adoption.",
    ),
  ]),
  section("acceptance", "قبول الشروط", "Accepting these terms", [
    p(
      "باستخدامك الخدمة أو إنشاء حساب أو إرسال طلب أو إتمام دفع، فإنك توافق على هذه الشروط وعلى سياسة الخصوصية. يجب أن تكون أهلًا قانونًا للتعاقد، أو أن تستخدم الخدمة لصالح منشأة بصلاحية منها.",
      "By using the service, creating an account, sending an order or completing a payment, you agree to these terms and the Privacy Policy. You must be legally able to contract, or use the service for an organization with its authority.",
    ),
    p(
      "القانون المصري يعطي قيمة إثباتية للموافقة الإلكترونية. تسجل بعض المسارات موافقتك مع إصدار الشروط (اشتراك Voice يسجل الإصدار 2026-12-self-service، وعرض التشغيل في AI Hub يتطلب تأكيدًا صريحًا). لا تعني هذه الشروط وجود موافقة إلكترونية موقعة مؤهلة في كل مسار.",
      "Egyptian law gives evidentiary weight to electronic acceptance. Some flows record your acceptance with a terms version (Voice subscriptions record version 2026-12-self-service; AI Hub launch offers require explicit confirmation). These terms do not imply a qualified electronic signature exists in every flow.",
    ),
    owner(
      "إضافة موافقة صريحة على الشروط وسياسة الخصوصية عند التسجيل المجاني في Voice، وإنشاء حساب عبر Google، ونماذج التواصل في AI Hub، وتوثيقها، تحتاج قرارًا وتنفيذًا في المنتجات. لا تدعي هذه الوثيقة أن ذلك مكتمل.",
      "Adding and recording explicit Terms and Privacy acceptance at free Voice registration, Google account creation and AI Hub contact forms needs a product decision and implementation. This document does not claim it is complete.",
    ),
  ]),
  section("products", "المنتجات والخدمات", "Products and services", [
    ul(
      ["Mizan Voice: مساعد صوتي للأعمال ومساحة عمل واشتراكات وقنوات وتكاملات. الميزات المتاحة تعتمد على الباقة وإعداد المنشأة.",
        "Mizan Voice: a business voice assistant, workspace, subscriptions, channels and integrations. Available features depend on your plan and organization configuration."],
      ["Mizan AI Hub: واجهة نماذج مُدارة وحسابات ومفاتيح ومحفظة وكتالوج وسوق. هي حاليًا في وصول مبكر، وقد تتغير الميزات والأسعار والنماذج المتاحة.",
        "Mizan AI Hub: a managed model API with accounts, keys, wallet, catalog and marketplace. It is currently in early access, and features, prices and available models may change."],
      ["Mizan AI Management OS (Mizan OS): المستودع العام الحالي مواصفات فقط. لا يوجد نظام تشغيل أو واجهة أو خدمة متاحة اليوم، ولا يجوز الاشتراك فيها أو الدفع مقابلها بناءً على هذه الشروط.",
        "Mizan AI Management OS (Mizan OS): the current public repository is specification-only. No runtime, UI or service is available today, and nothing here should be used to subscribe to or pay for it."],
    ),
    p(
      "عرض خدمة أو نموذج في الكتالوج أو التوثيق لا يعني إتاحتها لحسابك أو صلاحية شرائها. يتم التحقق من الإتاحة والاستحقاق عند الطلب.",
      "Listing a service or model in the catalog or documentation does not mean it is available to your account or for purchase. Availability and entitlement are checked at request time.",
    ),
    note(
      "لا تُوصف هنا خدمة غير مبنية كأنها متاحة. الميزات المخططة موسومة كخطة في المنتج أو التوثيق.",
      "Nothing that is not built is described here as available. Planned features are marked as planned in the product or documentation.",
    ),
  ]),
  section("accounts", "الحسابات والمفاتيح والاستخدام المقبول", "Accounts, keys and acceptable use", [
    ul(
      ["قدم بيانات دقيقة ومحدثة، واحفظ مفاتيح API وكلمات المرور بأمان. المفتاح الكامل يُعرض مرة واحدة فقط.",
        "Provide accurate, current information and keep API keys and passwords safe. The full key is shown once only."],
      ["أنت مسؤول عن النشاط الذي يحدث بمفاتيحك وحسابك، وعن إبلاغنا فورًا عن كشفها أو إساءة استخدامها.",
        "You are responsible for activity under your keys and account, and for telling us promptly about exposure or misuse."],
      ["لا تشارك الحساب مع من لا يملك صلاحية، ولا تتجاوز حدود الاستخدام أو الفوترة أو الصلاحيات، ولا تحاول الوصول إلى بيانات منشأة أخرى.",
        "Do not share the account with anyone without authority, bypass usage, billing or permission limits, or attempt to access another organization's data."],
      ["لا تستخدم الخدمة في نشاط غير قانوني، أو لانتهاك حقوق الغير، أو لإرسال برمجيات ضارة، أو لمضايقة الآخرين، أو لانتحال شخصية، أو لاتخاذ قرارات عالية الأثر بلا مراجعة بشرية.",
        "Do not use the service for unlawful activity, infringement, malware, harassment, impersonation, or high-impact decisions without human review."],
      ["لا تعِد بيع الخدمة أو توزيعها خارج الاتفاق، ولا تعكس هندسة النظام أو تحاول استخراج أسراره باستثناء ما يسمح به القانون.",
        "Do not resell or redistribute the service outside an agreement, or reverse engineer it or attempt to extract its secrets except as allowed by law."],
    ),
  ]),
  section("ai-limits", "الذكاء الاصطناعي وحدوده", "AI and its limits", [
    p(
      "مخرجات النماذج قد تكون غير دقيقة أو غير مكتملة أو متحيزة أو غير مناسبة للسياق. لا نضمن نتيجة معينة ولا دقة مطلقة. يجب مراجعة المخرجات بشرية قبل القرارات الطبية أو القانونية أو المالية أو أي قرار عالي الأثر.",
      "Model output may be inaccurate, incomplete, biased or unsuitable for the context. We do not guarantee a particular result or perfect accuracy. Human review is required before medical, legal, financial or any high-impact decisions.",
    ),
    p(
      "لا يقدم Mizan Voice تشخيصًا أو وصفًا دوائيًا أو ضمانًا طبيًا، ولا تقدم حلول LegalTech ممارسة للمحاماة أو استشارة قانونية باسم المنصة.",
      "Mizan Voice does not provide diagnosis, prescriptions or medical assurance, and LegalTech solutions are not the practice of law or legal advice in the platform's name.",
    ),
    p(
      "قد تختلف سياسات الاحتفاظ والتدريب بين مزودي النماذج، خصوصًا النماذج المجانية عبر OpenRouter. لا ترسل بيانات سرية إلا إذا كانت شروط المزود والاتفاق مع ميزان تسمح بذلك.",
      "Retention and training policies differ between model providers, especially free models routed through OpenRouter. Do not send confidential data unless the provider's terms and your agreement with Mizan permit it.",
    ),
  ]),
  section("content", "المحتوى والبيانات", "Content and data", [
    p(
      "تحتفظ بحقوقك في المحتوى الذي ترسله (المدخلات) وفق القانون. تمنح ميزان ترخيصًا محدودًا لاستضافة ومعالجة وإرسال هذا المحتوى إلى مزودي الخدمة والنماذج بالقدر اللازم لتقديم الخدمة وصيانتها وتأمينها.",
      "You keep your rights in the content you submit (inputs) as provided by law. You grant Mizan a limited license to host, process and send that content to service and model providers as needed to deliver, maintain and secure the service.",
    ),
    p(
      "حقوق المخرجات تحكمها أيضًا شروط مزود النموذج. لا تضمن ميزان ملكية حصرية أو حقوقًا في مخرجات لا يمنحها المزود. راجع شروط المزود قبل الاعتماد التجاري على المخرجات.",
      "Rights in output are also governed by the model provider's terms. Mizan does not guarantee exclusive ownership or rights in output that the provider does not grant. Review provider terms before commercial reliance.",
    ),
    ul(
      ["أنت مسؤول عن امتلاك حقوق المحتوى والحصول على الموافقات اللازمة من الأفراد المرتبطين بالبيانات التي ترسلها.",
        "You are responsible for owning the rights in your content and obtaining the required consents from individuals whose data you send."],
      ["لا ترسل بيانات صحية أو أسرارًا أو مستندات حساسة بلا داعٍ ولا أساس قانوني وضوابط مناسبة.",
        "Do not send health data, secrets or sensitive documents without need, legal basis and appropriate safeguards."],
      ["إذا كنت منشأة تعالج بيانات عملائها، فأنت مسؤولة عن إشعارهم والحصول على موافقاتهم وتعليماتهم إلى ميزان، وعن مراجعة اتفاق معالجة البيانات عند الاقتضاء.",
        "If you are an organization processing your customers' data, you are responsible for notifying them, obtaining consent, instructing Mizan, and reviewing a data-processing agreement where applicable."],
    ),
  ]),
  section("pricing", "الأسعار والدفع والرصيد", "Pricing, payment and credits", [
    p(
      "الأسعار بالجنيه المصري في المسارات التجارية الحالية، وتظهر العملة والسعر في المنتج وقت الطلب. الخدمة مدفوعة مقدمًا عبر رصيد المحفظة أو الاشتراك. تُقبل طلبات الشحن عبر مزودي الدفع المفعّلين، مثل Paymob أو XPay، وتُصدر الفواتير عبر Zoho عند إعدادها.",
      "Prices are in Egyptian pounds on the current commercial paths, and the currency and price are shown in the product at the time of order. Service is prepaid through wallet credits or a subscription. Top-ups are accepted through enabled payment providers such as Paymob or XPay, and invoices are issued through Zoho where configured.",
    ),
    p(
      "تتم بيانات البطاقة لدى مزود الدفع. نحفظ مرجع العملية والمبلغ والنتيجة وحالة الاسترداد. لا يُفعّل رصيد قبل التحقق من الدفع.",
      "Card details are handled by the payment provider. We store the transaction reference, amount, outcome and refund state. Credits are not activated before payment verification.",
    ),
    p(
      "الرصيد المشحون مخصص لاستخدام الخدمة، وتُحدد إمكانية استرداده بالبند التالي وبالقانون المنطبق. تُطبق الأسعار المعروضة عند الطلب، وقد تتغير للطلبات الجديدة.",
      "Top-up credits are for using the service; whether they can be refunded is governed by the next section and applicable law. The price shown at order time applies, and prices may change for future orders.",
    ),
    owner(
      "معالجة VAT والضرائب، ومسؤولية إصدار الإيصال أو الفاتورة، وسياسة الاسترداد للرصيد غير المستخدم، تحتاج قرارًا مالكيًا وقانونيًا. لا تدعي هذه الشروط وجود فاتورة ضريبية أو إعفاء غير مثبت.",
      "VAT and tax treatment, responsibility for receipts or tax invoices, and the refund policy for unused credits need owner and legal decisions. These terms do not claim a tax invoice or exemption that is not established.",
    ),
  ]),
  section("subscriptions", "الاشتراكات والتجديد والإلغاء والاسترداد", "Subscriptions, renewal, cancellation and refunds", [
    p(
      "اشتراك ميزان للأعمال في Voice يتجدد كل 30 يومًا عبر Paymob عند موافقتك على السعر وحدود الباقة المعروضة وقت الدفع. يمكنك إيقاف التجديد من بوابة المنشأة، وتستمر الخدمة حتى نهاية الفترة المدفوعة. تُراجع طلبات الاسترداد عبر قنوات الدعم.",
      "The Voice Mizan Business subscription renews every 30 days via Paymob when you accept the price and plan limits shown at payment. You can stop renewal from the organization portal, and service continues to the end of the paid period. Refund requests are reviewed through support.",
    ),
    p(
      "قد تُصدر فواتير عبر XPay حيث لا تتوفر بطاقات محفوظة أو خصم تلقائي. الرصيد في AI Hub مدفوع مقدمًا. عروض التشغيل المحدودة قد تنتهي دون تجديد تلقائي؛ في العرض الحالي تنتهي السعة خلال سبعة أيام من توفيرها، ويُراجع الرصيد غير المستخدم وأي استرداد يدويًا.",
      "XPay invoices may be issued where saved cards or automatic charging are unavailable. AI Hub credits are prepaid. Limited launch offers may end without automatic renewal; in the current offer, capacity ends within seven days of being provided, and unused balance and any refund are reviewed manually.",
    ),
    p(
      "إذا كنت مستهلكًا، فلا تحد هذه الشروط من حقوقك الإلزامية في الإلغاء أو الاسترداد أو الاستبدال المقررة بالقانون المصري.",
      "If you are a consumer, these terms do not limit your mandatory cancellation, refund or replacement rights under Egyptian law.",
    ),
    owner(
      "سياسة الاسترداد والانسحاب ومدة الاستثناء القانوني، والتمييز بين المستهلك والمنشأة، ومصير الرصيد عند الإنهاء، تحتاج قرارًا مالكيًا وقانونيًا. لا نخترع نسبة أو مدة في هذه الوثيقة.",
      "The refund and withdrawal policy, any statutory cooling-off period, consumer-versus-business treatment and what happens to credits on termination need owner and legal decisions. We do not invent a rate or period here.",
    ),
  ]),
  section("availability", "التوافر والتفعيل والتغييرات", "Availability, activation and changes", [
    p(
      "في مسار التفعيل الذاتي في AI Hub، الوقت المستهدف لتفعيل الخدمة بعد تأكيد الدفع هو 15–30 دقيقة، حسب جاهزية المزود، وليس وعدًا أو اتفاق مستوى خدمة. قد تتأخر الخدمة عند أعطال المزودين أو مراجعة الدفع أو نقص السعة.",
      "On AI Hub's self-service activation path, the target activation time after payment confirmation is 15–30 minutes, subject to provider readiness; it is not a promise or service-level agreement. Service may be delayed by provider outages, payment review or capacity constraints.",
    ),
    p(
      "قد نغير الميزات أو نعلق جزءًا منها أو نوقف منتجًا في مرحلة الوصول المبكر. سنبذل جهدًا معقولًا للإشعار حيث يؤثر ذلك جوهريًا على الخدمة المدفوعة، مع مراعاة حقوقك القانونية.",
      "We may change features, suspend parts of the service or discontinue an early-access product. We will make reasonable efforts to notify you where that materially affects paid service, subject to your legal rights.",
    ),
  ]),
  section("ip", "الملكية الفكرية", "Intellectual property", [
    p(
      "الموقع والبرمجيات والعلامات والتصاميم والوثائق مملوكة لميزان أو مرخصيها وتحميها قوانين الملكية الفكرية. نمنحك ترخيصًا محدودًا وغير حصري وغير قابل للتحويل لاستخدام الخدمة وفق هذه الشروط وجدول الطلب.",
      "The site, software, marks, designs and documentation are owned by Mizan or its licensors and protected by intellectual property law. We grant you a limited, non-exclusive, non-transferable license to use the service under these terms and your order.",
    ),
    p(
      "لا يجوز نسخ الخدمة أو إعادة استخدام مكوناتها التقنية إلا بموجب اتفاق أو تصريح قانوني. تظل حقوق الطرفين السابقة ملكًا لأصحابها.",
      "You may not copy the service or reuse its technical components except under an agreement or legal permission. Each party's pre-existing rights remain its own.",
    ),
  ]),
  section("third-parties", "التكاملات والأطراف الثالثة", "Integrations and third parties", [
    p(
      "تعتمد بعض الميزات على خدمات خارجية، منها Cloudflare وGoogle وOpenRouter ومزودو النماذج وDeepgram وGradium وElevenLabs وZoho وComposio وMeta وTelegram وCal.com وPaymob وXPay وLangfuse. تخضع تلك الخدمات لشروط وسياسات مزوديها.",
      "Some features depend on external services including Cloudflare, Google, OpenRouter and upstream model providers, Deepgram, Gradium, ElevenLabs, Zoho, Composio, Meta, Telegram, Cal.com, Paymob, XPay and Langfuse. Those services are governed by their providers' terms and policies.",
    ),
    p(
      "لا نتحكم في استمرار خدمات الغير أو توافرها، ولا نضمنها. قد يؤدي تغيير مزود أو سحب صلاحية إلى تعطيل تكامل. لإزالة وصول متكامل، ألغِه من المزود ومن ميزان معًا.",
      "We do not control or guarantee third-party services. A provider change or revoked permission may disable an integration. To remove integrated access, revoke it both at the provider and at Mizan.",
    ),
  ]),
  section("suspension", "التعليق والإنهاء", "Suspension and termination", [
    p(
      "يجوز لنا تعليق أو إنهاء الوصول عند إخلال جوهري، أو استخدام غير قانوني، أو خطر أمني، أو عدم سداد، أو مخالفة التزام قانوني، مع مراعاة التناسب والحقوق القانونية. يمكنك التوقف عن الاستخدام في أي وقت، وإنهاء الاشتراك وفق بند التجديد.",
      "We may suspend or terminate access for material breach, unlawful use, a security risk, non-payment or a legal requirement, respecting proportionality and your legal rights. You may stop using the service at any time and end a subscription under the renewal section.",
    ),
    p(
      "بعد الإنهاء، تُعالج البيانات وفق سياسة الخصوصية والاتفاق. لا تمنح هذه الشروط استردادًا تلقائيًا للرصيد، ويُحال ذلك إلى القرار المالكي في بند الاسترداد.",
      "After termination, data is handled under the Privacy Policy and your agreement. These terms do not grant an automatic credit refund; that is subject to the owner decision in the refund section.",
    ),
  ]),
  section("warranty", "الضمانات وإخلاء المسؤولية", "Warranties and disclaimers", [
    p(
      "نقدم الخدمة بعناية معقولة، لكنها تُقدم «كما هي» و«حسب التوافر» بالقدر الذي يسمح به القانون، دون ضمان ملاءمتها لغرض معين أو نتيجة تجارية أو استمرارها دون انقطاع. نوصي بمراجعة المخرجات واختبار التكاملات قبل الاعتماد عليها.",
      "We provide the service with reasonable care, but it is provided \"as is\" and \"as available\" to the extent permitted by law, without a warranty of fitness for a particular purpose, commercial result or uninterrupted availability. Review outputs and test integrations before relying on them.",
    ),
    p(
      "لا تستبعد هذه الشروط أي ضمان أو مسؤولية لا يجوز استبعادها قانونًا، بما في ذلك المسؤولية عن الغش أو الخطأ الجسيم أو الوفاة أو الإصابة الشخصية أو الحقوق الإلزامية للمستهلك.",
      "These terms do not exclude any warranty or liability that cannot lawfully be excluded, including liability for fraud, gross negligence, death or personal injury, or mandatory consumer rights.",
    ),
  ]),
  section("liability", "حدود المسؤولية", "Limitation of liability", [
    p(
      "إلى الحد الذي يسمح به القانون، لا نتحمل المسؤولية عن الخسائر غير المباشرة أو التبعية أو فقد الأرباح أو فقد البيانات غير القابلة للاستعادة بسبب عدم اتخاذك نسخة احتياطية، أو عن قرارات اتخذتها بالاعتماد على مخرجات آلية دون مراجعة بشرية.",
      "To the extent permitted by law, we are not liable for indirect or consequential loss, lost profits, or unrecoverable data loss caused by your failure to keep a backup, or for decisions you made relying on automated output without human review.",
    ),
    owner(
      "سقف المسؤولية، وهل تستبعد بعض أنواع الخسارة، وكيف يختلف ذلك للمستهلك عن المنشأة، قرار مالكي وقانوني مطلوب. لا تضع هذه الوثيقة رقمًا غير معتمد.",
      "The liability cap, whether any loss types are excluded, and how consumer and business treatment differ need owner and legal decisions. This document sets no unapproved figure.",
    ),
  ]),
  section("indemnity", "التعويض", "Indemnity", [
    p(
      "إلى الحد الذي يسمح به القانون، تعوض ميزان عن المطالبات والخسائر الناشئة عن استخدامك غير المشروع أو إخلالك بهذه الشروط أو انتهاكك حقوق الغير أو عدم حصولك على الموافقات اللازمة للبيانات التي أرسلتها. هذا البند لا ينقل مسؤولية لا يجوز نقلها قانونًا.",
      "To the extent permitted by law, you indemnify Mizan against claims and losses arising from your unlawful use, breach of these terms, infringement of third-party rights or failure to obtain required consents for data you submitted. This clause does not shift liability that cannot legally be shifted.",
    ),
  ]),
  section("law", "القانون والاختصاص", "Governing law and jurisdiction", [
    p(
      "تخضع هذه الشروط والعلاقة التعاقدية لأحكام القانون المصري. تختص المحاكم المصرية وفق قواعد الاختصاص القانونية، دون المساس بأي قواعد إلزامية لحماية المستهلك أو اختصاص لا يجوز الاتفاق على تغييره.",
      "These terms and the contractual relationship are governed by Egyptian law. Egyptian courts have jurisdiction under applicable jurisdictional rules, without affecting mandatory consumer protections or jurisdiction that cannot be changed by agreement.",
    ),
    owner(
      "هل يُقصد التحكيم أو محكمة أو مكان محدد؟ وهل العلاقة بين المستهلك والمنشأة متمايزة في العقد؟ هذه قرارات مالكية وقانونية مطلوبة قبل النشر التجاري.",
      "Whether arbitration, a specific court or venue is intended, and how consumer and business relationships are distinguished in the contract, are owner and legal decisions required before commercial publication.",
    ),
  ]),
  section("changes", "تعديل الشروط", "Changes to these terms", [
    p(
      "قد نحدّث هذه الشروط. يظهر الإصدار والتاريخ على الصفحة، ويُطبق الإصدار المنشور من تاريخه على الاستخدام اللاحق. إذا كان التغيير جوهريًا، سنعلنه عبر الموقع أو البريد حيث تقتضي ذلك الممارسة الجيدة أو القانون. لا تؤثر التغييرات على اتفاق سابق إلا بالطريقة التي يسمح بها القانون.",
      "We may update these terms. The version and date appear on the page, and the published version applies from its date to later use. If a change is material, we will announce it on the site or by email where good practice or the law requires it. Changes do not affect an earlier agreement except as the law allows.",
    ),
  ]),
  section("contact", "التواصل", "Contact", [
    p(
      `لأسئلة الشروط أو الدعم أو الفوترة: ${LEGAL_CONTACT}، هاتف ${LEGAL_PHONE}، ${LEGAL_ADDRESS.ar}.`,
      `For questions about these terms, support or billing: ${LEGAL_CONTACT}, phone ${LEGAL_PHONE}, ${LEGAL_ADDRESS.en}.`,
    ),
    note(
      "البنود المعلّمة «قرار مالك مطلوب» ليست شروطًا مكتملة، بل معلومات ناقصة في المستودعات أو تحتاج مراجعة قانونية. نُشرت صراحة بدلًا من اختراع قيمة لها.",
      "Blocks marked \"Owner decision required\" are not completed terms but missing information in the repositories or points needing legal review. They are published explicitly rather than filled with an invented value.",
    ),
  ]),
];

/* ---------------------------------------------------------------------------- Export */

export const LEGAL_DOCUMENTS = Object.freeze({
  privacy: Object.freeze({
    id: "privacy",
    path: "/privacy",
    title: t("سياسة الخصوصية", "Privacy Policy"),
    lead: t(
      "كيف تجمع ميزان البيانات وتعاملها وتشاركها وتحتفظ بها في Mizan Voice وMizan AI Hub وMizan OS.",
      "How Mizan collects, uses, shares and retains data across Mizan Voice, Mizan AI Hub and Mizan OS.",
    ),
    products: t(
      "تنطبق على Mizan Voice · Mizan AI Hub · Mizan OS",
      "Applies to Mizan Voice · Mizan AI Hub · Mizan OS",
    ),
    sections: privacySections,
  }),
  terms: Object.freeze({
    id: "terms",
    path: "/terms",
    title: t("شروط الاستخدام", "Terms of Use"),
    lead: t(
      "الشروط التي تحكم استخدام Mizan Voice وMizan AI Hub وMizan OS والمواقع والواجهات المرتبطة بها.",
      "The terms governing use of Mizan Voice, Mizan AI Hub, Mizan OS and the related websites and APIs.",
    ),
    products: t(
      "تنطبق على Mizan Voice · Mizan AI Hub · Mizan OS",
      "Applies to Mizan Voice · Mizan AI Hub · Mizan OS",
    ),
    sections: termsSections,
  }),
});
