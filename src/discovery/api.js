// Public API discovery only. Never read customer, billing, provider, or request identity state.
const ORIGIN = "https://ai.mizanconsult.com";
const CATALOG = "/.well-known/api-catalog";
const OPENAPI = "/openapi.json";
const AUTH = "/auth.md";
const PUBLIC_DOCUMENTS = new Set(["/", "/docs", CATALOG, OPENAPI, AUTH]);
const BEARER = [{ MizanApiKey: [] }];

const jsonContent = (schema) => ({ "application/json": { schema } });
const object = (properties, required = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });
const string = { type: "string" };
const integer = { type: "integer" };
const bool = { type: "boolean" };
const array = (items) => ({ type: "array", items });
const availability = { type: "string", enum: ["available", "unavailable"] };

const COLLECTIONS = [
  { path: "/v1/services", description: "Public service information; listed entries are not necessarily purchasable.", schema: object({ services: array(object({ id: string, name: string, sellable: bool }, ["id", "name"])) }, ["services"]) },
  { path: "/v1/pricing", managedDescription: "Current commercial prices in Egyptian pounds; availability may change.", description: "Service plans in US dollars in legacy mode.", schema: object({ currency: string }, ["currency"]) },
];
const MANAGED_COLLECTIONS = [
  { path: "/v1/status", description: "General inference and checkout status, not account entitlement.", schema: object({ inference: availability, checkout: availability }, ["inference", "checkout"]) },
  { path: "/v1/catalog", description: "Public model discovery. Quotes are indicative; listing does not grant inference access.", schema: object({ currency: { const: "EGP" }, quote_only: { const: true }, models: array(object({ id: string, name: string, quote_only: { const: true } }, ["id", "name", "quote_only"])) }, ["currency", "quote_only", "models"]), unavailable: "Catalog temporarily unavailable." },
  { path: "/v1/marketplace", description: "Public skill descriptions, not installed skills, account connections, execution grants or evidence of live tool execution.", schema: object({ skills: array(object({ id: string }, ["id"])) }, ["skills"]) },
];

function getOperation({ description, schema, unavailable }) {
  return { description, responses: {
    200: { description: "Success", content: jsonContent(schema) },
    ...(unavailable ? { 503: { description: unavailable } } : {}),
  } };
}

function completionOperation(managed, legacyPath) {
  const roles = managed ? ["system", "developer", "user", "assistant"] : ["system", "user", "assistant"];
  const properties = {
    model: { ...string, description: "Use an available model ID; omission requires a deployment default." },
    messages: {
      ...array(object({ role: { type: "string", enum: roles }, content: { type: "string", minLength: 1, maxLength: 32000 } }, ["role", "content"])),
      minItems: 1, maxItems: 50,
    },
    ...(managed ? { max_tokens: { ...integer, minimum: 1, description: "Output token limit; maximum depends on the selected model." },
      max_completion_tokens: { ...integer, minimum: 1, description: "Output token limit; takes precedence over max_tokens. Maximum depends on the selected model." },
      stream: { const: false }, n: { const: 1 },
      response_format: object({ type: { const: "text" } }, ["type"]),
      temperature: { type: "number", minimum: 0, maximum: 2 },
      top_p: { type: "number", minimum: 0, maximum: 1 },
      mizan_skill: { type: "string", description: "ID of a skill already installed on the authorized account; not an external tool grant." },
      mizan_tools: { type: "array", minItems: 1, maxItems: 2, uniqueItems: true, items:{enum:["text-stats","json-format"]}, description:"Optional native tools, explicitly granted. Requires an enabled compatible model route; executes at most one model-selected tool after inference settlement. Returns mizan_tool_execution; no second model call." },
    } : {}),
  };
  return {
    description: managed
      ? "Single-choice non-streaming text chat. Requires an authorized key, an available model and an eligible funded account within configured limits. Check live availability before promising use."
      : "Legacy managed text chat. Requires an authorized key and configured model; existing plan limits apply.",
    ...(legacyPath && managed ? { deprecated: true } : {}),
    security: BEARER,
    requestBody: { required: true, content: jsonContent({
      ...object(properties, ["messages"]),
      ...(managed ? { not: { anyOf: [{ required: ["tools"] }, { required: ["functions"] }] } } : {}),
    }) },
    responses: {
      200: { description: "Text completion", content: jsonContent(object({
        id: string, object: { const: "chat.completion" }, model: string,
        choices: array(object({ message: object({ role: { const: "assistant" }, content: string, tool_calls: array(object({id:string,type:{const:"function"},function:object({name:string,arguments:string})})) }, ["role", "content"]) }, ["message"])),
        ...(managed?{mizan_tool_execution:object({status:string,receipt_id:string,tool_id:string,code:string,result:{type:"object"}})}:{}),
      }, ["id", "object", "model", "choices"])) },
      400: { description: "Invalid request or unsupported option" },
      401: { description: "Missing or invalid key" },
      402: { description: "Insufficient credits, spending limit, or quota" },
      403: { description: "Not authorized for the current account or environment" },
      413: { description: "Input too large" },
      429: { description: "Rate limit exceeded" },
      502: { description: "Inference failed" },
      ...(managed ? { 404: { description: "Model or selected skill not found" }, 503: { description: "Inference or funded capacity unavailable" } } : {}),
    },
  };
}

function openapi(managed) {
  const collections = managed ? [...COLLECTIONS, ...MANAGED_COLLECTIONS] : COLLECTIONS;
  const paths = Object.fromEntries(collections.map(({ path, managedDescription, ...route }) => [
    path, { get: getOperation({ ...route, description: managed && managedDescription ? managedDescription : route.description }) },
  ]));
  if (managed) {
    paths["/v1/models"] = { get: {
      description: "Lists currently available models for this authenticated account. An empty list is valid. It is not the public model quote catalog.",
      security: BEARER,
      responses: {
        200: { description: "Model list", content: jsonContent(object({
          object: { const: "list" }, data: array(object({ id: string, object: { const: "model" } }, ["id", "object"])),
        }, ["object", "data"])) },
        401: { description: "Missing or invalid key" },
        403: { description: "Account or environment access denied" },
        503: { description: "Model catalog unavailable" },
      },
    } };
    paths["/v1/chat/completions"] = { post: completionOperation(true, false) };
  }
  paths["/v1/ai/chat/completions"] = { post: completionOperation(managed, true) };
  return {
    openapi: "3.1.2", info: { title: "Mizan API Gate", version: "1.0.0", description: "Public developer contract. Documented does not mean operationally available or authorized." },
    servers: [{ url: ORIGIN }],
    externalDocs: { url: ORIGIN + "/docs", description: "English developer documentation" },
    paths,
    components: { securitySchemes: { MizanApiKey: { type: "http", scheme: "bearer", description: "A Mizan-generated API key; not OAuth. Keep it in a secret store." } } },
  };
}

function catalog(managed) {
  return { linkset: [{
    anchor: ORIGIN + "/v1/services",
    "service-desc": [{ href: ORIGIN + OPENAPI, type: "application/json", title: "OpenAPI" }],
    "service-doc": [
      { href: ORIGIN + "/docs", type: "text/html", hreflang: ["en"] },
      ...(managed ? [{ href: ORIGIN + "/docs?lang=ar", type: "text/html", hreflang: ["ar"] }] : []),
      { href: ORIGIN + AUTH, type: "text/markdown", title: "Access requirements" },
    ],
    status: [{ href: ORIGIN + (managed ? "/v1/status" : "/health"), type: "application/json" }],
  }, {
    anchor: ORIGIN + CATALOG,
    item: ["/v1/services", "/v1/pricing", ...(managed ? ["/v1/status", "/v1/catalog", "/v1/marketplace"] : [])]
      .map(path => ({ href: ORIGIN + path })),
  }] };
}

function authDocument(managed) {
  const entry = managed ? `
1. A human customer opens [Mizan account](${ORIGIN}/account), verifies their email and creates or revokes an API key in that verified session.
2. Give an authorized client a key through its secret store. Set the \`Authorization: Bearer <key>\` header. Never put a key in a URL, logs, or conversations.
3. Discover account-accessible models using \`GET /v1/models\`. An empty list does not grant inference. Check \`GET /v1/status\` for general availability and use the account page for activation, credit and spending limits.
4. Follow the [OpenAPI contract](${ORIGIN}/openapi.json) and [developer docs](${ORIGIN}/docs). Do not retry a call automatically if the caller has not authorized spend.
` : `
This deployment is not in managed account mode. Use an existing key authorized for this deployment and follow its [developer docs](${ORIGIN}/docs).
`;
  return `# Mizan API Gate access instructions

These are human-assisted access instructions. This service does **not** offer automated agent registration, OAuth discovery or a token exchange through this document. Do not impersonate a user or automate account creation, verification or payment.

Resource server: ${ORIGIN}
${entry}
Open discovery pages do not confer access to private resources. A model quote or Marketplace listing is not an entitlement or evidence of live execution.

## تعليمات الوصول بالعربي

${managed
    ? "صاحب الحساب بيأكد بريده من صفحة الحساب ويصدر مفتاح API بنفسه. خزّن المفتاح في مخزن أسرار وابعته في ترويسة Authorization فقط. توافر النموذج العام غير صلاحية الحساب، والتنفيذ مرتبط بحالة التفعيل والرصيد والحدود."
    : "استخدم مفتاح مصرح به للبيئة دي واتبع التوثيق."}
لا يدعم الملف تسجيل الوكلاء تلقائيًا أو إصدار مفاتيح نيابةً عن المستخدم. ${managed ? `[التوثيق بالعربي](${ORIGIN}/docs?lang=ar)` : `[التوثيق بالإنجليزي](${ORIGIN}/docs)`}.
`;
}

export function apiDiscoveryResponse(request, url, managed) {
  if (!["GET", "HEAD"].includes(request.method)) return null;
  let type, body;
  if (url.pathname === CATALOG) {
    type = 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"';
    body = JSON.stringify(catalog(managed));
  } else if (url.pathname === OPENAPI) {
    type = "application/json";
    body = JSON.stringify(openapi(managed));
  } else if (url.pathname === AUTH) {
    type = "text/markdown; charset=utf-8";
    body = authDocument(managed);
  } else return null;
  return new Response(request.method === "HEAD" ? null : body, {
    headers: { "content-type": type, "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" },
  });
}

export function applyApiDiscoveryLinks(request, url, response, headers, managed) {
  if (!["GET", "HEAD"].includes(request.method) || response.status !== 200 || !PUBLIC_DOCUMENTS.has(url.pathname) ||
      request.headers.has("authorization") || request.headers.has("cookie")) return;
  headers.append("link", [
    `<${ORIGIN}${CATALOG}>; rel="api-catalog"; type="application/linkset+json"`,
    `<${ORIGIN}${OPENAPI}>; rel="service-desc"; type="application/json"`,
    `<${ORIGIN}/docs>; rel="service-doc"; type="text/html"; hreflang="en"`,
    ...(managed ? [`<${ORIGIN}/docs?lang=ar>; rel="service-doc"; type="text/html"; hreflang="ar"`] : []),
  ].join(", "));
}
