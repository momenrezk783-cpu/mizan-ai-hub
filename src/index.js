import { marketplacePage } from "./web/marketplace.js";
import { publicVisibilityResponse, applyPublicVisibilityHeaders } from "./web/public-visibility.js";
// Mizan AI Hub — HTTP entry point.
//
// Independence: this Worker shares no binding, secret, route or table with Cloudflare OS or
// Mizan Voice. Cloudflare OS reaches the Hub only over its public HTTPS API, exactly as any
// other customer would.

import { createRegistry } from "./services/registry.js";
import aiApi from "./services/ai-api.js";
import mcpGateway from "./services/mcp-gateway.js";
import {
  fail,
  json,
  html,
  currentPeriod,
  corsHeaders,
  errorResponse,
  readJson,
  requireEmail,
  requireString,
  optionalString,
  slugify,
} from "./lib/http.js";
import {
  buildNettingStatement,
  signStatement,
  getStatement,
  listStatements,
} from "./agents/settlement.js";
import { listAgents, registerAgent, createShowcase, findAgentByHandle, agentProfile } from "./agents/registry.js";
import { agentRegistryPage, agentProfilePage } from "./web/agents.js";
import { landingPage, docsPage, consolePage, visibilityPage } from "./web/pages.js";
import { websiteIntelligencePage } from "./web/website-intelligence.js";
import { sovereigntyPage } from "./web/sovereignty.js";
import { legalPage } from "./legal/pages.js";
import { landingPage as productLandingPage } from "./web/landing.js";
import { authenticate, requireAdmin } from "./lib/auth.js";
import { runFreeSync } from "./commercial/discovery/run.js";
import { issueKey, maskKey } from "./lib/keys.js";
import { monthlyChargeCents, formatUsd, overageUnits } from "./lib/money.js";
import * as store from "./lib/store.js";
import { commercialPage } from "./web/commercial.js";
import { operatorPage } from "./web/operator.js";
import { commercialStatus, dispatchCommercial, managed, reconcile } from "./commercial/routes.js";
import { googleCallback, googleStart } from "./identity/routes.js";
import { probe } from "./commercial/inference.js";
import { bodyJson, fixture } from "./commercial/shared.js";
import { apiDiscoveryResponse, applyApiDiscoveryLinks } from "./discovery/api.js";

const registry = createRegistry([aiApi, mcpGateway]);

const VERSION = "0.1.0";

/* ---------------------------------------------------------------------------- handlers */

function handleHealth({ env }) {
  return json({
    status: "ok",
    service: "mizan-ai-hub",
    version: VERSION,
    environment: env.ENVIRONMENT ?? "unknown",
    time: new Date().toISOString(),
  });
}

/** A browser sends Accept: text/html; an API client sends *\/* or application/json. */
function wantsHtml(request) {
  return String(request.headers.get("accept") || "").includes("text/html");
}

function handleIndex({ request, url, env }) {
  const base = url.origin;

  if (wantsHtml(request)) {
    const service = registry.get(aiApi.id);
    const blocked = registry.list().filter((entry) => !entry.sellable);
    return html(landingPage({ service, blocked, baseUrl: base }), {
      cache: "public, max-age=300",
    });
  }

  return json({
    name: "Mizan AI Hub",
    version: VERSION,
    description: "Managed AI services for businesses, developers and website owners.",
    endpoints: {
      health: `${base}/health`,
      services: `${base}/v1/services`,
      pricing: `${base}/v1/pricing`,
      signup: `${base}/v1/tenants`,
      ...(managed(env) ? { status: `${base}/v1/status`, account: `${base}/account` } : {}),
      keys: `${base}/v1/keys`,
      usage: `${base}/v1/usage`,
    },
    pages: {
      website: `${base}/`,
      visibility: `${base}/visibility`,
      website_intelligence: `${base}/website-intelligence`,
      sovereignty: `${base}/sovereignty`,
      privacy: `${base}/privacy`,
      terms: `${base}/terms`,
      docs: `${base}/docs`,
      console: `${base}/console`,
    },
    authentication: "Authorization: Bearer <api-key>",
  });
}

function handleDocs({ url }) {
  const service = registry.get(aiApi.id);
  return html(docsPage({ service, baseUrl: url.origin }), { cache: "public, max-age=300" });
}

function handleConsole({ url }) {
  // Never cached: the console is a key-entry surface and must not sit in a shared cache.
  return html(consolePage({ baseUrl: url.origin }), { cache: "no-store" });
}

function handleVisibility({ url }) {
  return html(visibilityPage({ baseUrl: url.origin }), { cache: "public, max-age=300" });
}

function handleWebsiteIntelligence({ url }) {
  return html(websiteIntelligencePage({ baseUrl: url.origin, ar: url.searchParams.get("lang") === "ar" }),
    { cache: "public, max-age=300" });
}

function handleSovereignty({ url }) {
  return html(sovereigntyPage({ baseUrl: url.origin, ar: url.searchParams.get("lang") === "ar" }),
    { cache: "public, max-age=300" });
}

/**
 * The two central legal documents. English is the default; Arabic is served with ?lang=ar.
 */
function handleLegal({ url, document }) {
  const language = url.searchParams.get("lang") === "ar" ? "ar" : "en";
  return html(legalPage({ document, language, baseUrl: url.origin }),
    { cache: "public, max-age=300" });
}

/**
 * Public enquiry capture. This is the only write on the site that creates no account and no
 * key: the visibility service is delivered by a person, so the outcome is a lead, not a token.
 */
async function handleCreateLead({ request, env }) {
  const body = await readJson(request);
  const email = requireEmail(body);
  const company = requireString(body, "company", { maxLength: 120 });
  const name = optionalString(body, "name", "", 120);
  const website = optionalString(body, "website", "", 200);
  const interest = optionalString(body, "interest", "visibility-audit", 60);
  const message = optionalString(body, "message", "", 2000);

  const id = `lead_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  await store.insertLead(env.DB, { id, name, email, company, website, interest, message });
  await store.appendAudit(env.DB, {
    tenantId: null,
    actor: "public",
    action: "lead.created",
    detail: { lead_id: id, interest },
  });

  return json(
    {
      id,
      received: true,
      message: "Enquiry received. We will reply to the address you gave.",
    },
    { status: 202 },
  );
}

async function handleAdminLeads({ env }) {
  const [total, leads] = await Promise.all([
    store.countLeads(env.DB),
    store.recentLeads(env.DB, 50),
  ]);
  return json({ total, leads });
}

async function handleServices({ env }) {
  const services = registry.catalog();
  if (!managed(env)) return json({ services });
  const status = await commercialStatus(env);
  return json({ services: services.map((service) => service.id === aiApi.id ? {
    ...service, sellable: status.checkout === "available", plans: [],
    pricing: "/v1/pricing", inference: status.inference,
  } : service) });
}

async function handleService({ params, env }) {
  const service = registry.get(params.id);
  if (!service) throw fail(404, "service_not_found", `No service with id "${params.id}".`);
  if (managed(env) && service.id === aiApi.id) {
    const status = await commercialStatus(env);
    return json({ id: service.id, name: service.name, unit: service.unit,
      sellable: status.checkout === "available", inference: status.inference, pricing: "/v1/pricing",
      routes: ["/v1/models", "/v1/chat/completions", "/v1/ai/chat/completions"]
        .map((path) => ({ path, method: path.endsWith("/models") ? "GET" : "POST", auth_required: true })),
    });
  }
  return json({
    id: service.id,
    name: service.name,
    summary: service.summary,
    unit: service.unit,
    unit_label: service.unitLabel,
    sellable: service.sellable,
    ...(service.blockedBy ? { blocked_by: service.blockedBy } : {}),
    plans: service.plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      price_monthly_cents: plan.priceMonthlyCents,
      price_monthly_display: formatUsd(plan.priceMonthlyCents),
      included_units: plan.includedUnits,
      overage_micros_per_unit: plan.overageMicrosPerUnit,
    })),
    routes: service.routes.map((route) => ({
      method: route.method,
      path: route.path,
      auth_required: route.auth,
    })),
  });
}

function handlePricing() {
  const services = registry.list().map((service) => ({
    id: service.id,
    name: service.name,
    unit: service.unit,
    sellable: service.sellable,
    ...(service.blockedBy ? { blocked_by: service.blockedBy } : {}),
    plans: service.plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      price_monthly_cents: plan.priceMonthlyCents,
      price_monthly_display: formatUsd(plan.priceMonthlyCents),
      included_units: plan.includedUnits,
      overage_micros_per_unit: plan.overageMicrosPerUnit,
      // Worked example so a buyer can price a month without arithmetic.
      example: {
        units: plan.includedUnits * 2,
        charge_cents: monthlyChargeCents(plan, plan.includedUnits * 2),
        charge_display: formatUsd(monthlyChargeCents(plan, plan.includedUnits * 2)),
      },
    })),
  }));
  return json({ currency: "USD", services });
}

async function handleCreateTenant({ request, env }) {
  const body = await readJson(request);
  const name = requireString(body, "name", { maxLength: 100 });
  const email = requireEmail(body);
  const requestedService = optionalString(body, "service", aiApi.id, 40);

  const service = registry.get(requestedService);
  if (!service) {
    throw fail(400, "unknown_service", `No service with id "${requestedService}".`);
  }
  if (!service.sellable) {
    throw fail(409, "service_not_available", `${service.name} is not available yet.`);
  }

  if (await store.findTenantByEmail(env.DB, email)) {
    throw fail(409, "email_in_use", "An account already exists for that email address.");
  }

  const tenantId = `ten_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  let slug = slugify(name);
  if (await store.findTenantBySlug(env.DB, slug)) {
    slug = `${slug}-${tenantId.slice(-6)}`;
  }

  // Account creation is identity only. It issues no API key, opens no subscription and
  // grants no model, tool or integration access; every protected service checks entitlement
  // server-side, and API credentials are issued separately to eligible accounts.
  await store.createTenant(env.DB, { id: tenantId, slug, name, email });

  await store.appendAudit(env.DB, {
    tenantId,
    actor: "self-service",
    action: "tenant.created",
    detail: { service: service.id, email },
  });

  return json(
    { tenant: { id: tenantId, slug, name, email, status: "active" } },
    { status: 201 },
  );
}

async function handleListKeys({ env, auth }) {
  const keys = await store.listApiKeys(env.DB, auth.tenantId);
  return json({
    keys: keys.map((row) => ({
      id: row.id,
      masked: maskKey(row.mode, row.prefix),
      mode: row.mode,
      label: row.label,
      created_at: row.created_at,
      last_used_at: row.last_used_at,
      revoked_at: row.revoked_at,
    })),
  });
}

async function handleCreateKey({ request, env, auth, account }) {
  const body = account ? await bodyJson(request, 4096) : await readJson(request).catch(() => ({}));
  const label = optionalString(body, "label", "Additional", 60);
  const mode = optionalString(body, "mode", auth.mode, 4);
  if ((mode !== "live" && mode !== "test") || (account && mode !== auth.mode)) {
    throw fail(400, "invalid_field", '"mode" must be "live" or "test".');
  }

  const key = await issueKey({ mode, pepper: env.API_KEY_PEPPER });
  const keyId = `key_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const inserted = await store.insertApiKey(env.DB, {
    id: keyId,
    tenantId: auth.tenantId,
    prefix: key.prefix,
    secretHash: key.secretHash,
    mode: key.mode,
    label,
    ...(account ? { maximum: 10 } : {}),
  });
  if (account && !inserted) throw fail(409, "key_limit", "Revoke a key before creating another.");

  await store.appendAudit(env.DB, {
    tenantId: auth.tenantId,
    actor: auth.keyId,
    action: "key.created",
    detail: { key_id: keyId, mode },
  });

  return json(
    {
      id: keyId,
      key: key.plaintext,
      mode: key.mode,
      label,
      warning: "This is the only time the full key is shown.",
    },
    { status: 201 },
  );
}

async function handleRevokeKey({ env, auth, params }) {
  const revoked = await store.revokeApiKey(env.DB, auth.tenantId, params.id);
  if (!revoked) {
    throw fail(404, "key_not_found", "No active key with that id on this account.");
  }
  await store.appendAudit(env.DB, {
    tenantId: auth.tenantId,
    actor: auth.keyId,
    action: "key.revoked",
    detail: { key_id: params.id },
  });
  return json({ id: params.id, revoked: true });
}

async function handleUsage({ env, auth }) {
  const period = currentPeriod();
  const counters = await store.usageForTenant(env.DB, auth.tenantId, period);

  const services = [];
  for (const service of registry.list()) {
    const counter = counters.find((row) => row.service_id === service.id);
    const used = counter?.units ?? 0;
    const plan = await store.getSubscriptionPlan(env.DB, auth.tenantId, service.id);
    const included = plan?.included_units ?? 0;
    const overageRate = plan?.overage_micros_per_unit ?? 0;
    const chargeCents = plan
      ? monthlyChargeCents(
          {
            priceMonthlyCents: plan.price_monthly_cents,
            includedUnits: included,
            overageMicrosPerUnit: overageRate,
          },
          used,
        )
      : 0;

    services.push({
      service_id: service.id,
      service_name: service.name,
      unit: service.unit,
      subscribed: Boolean(plan),
      plan_id: plan?.plan_id ?? null,
      period,
      units_used: used,
      requests: counter?.requests ?? 0,
      included_units: included,
      overage_units: overageUnits(used, included),
      estimated_charge_cents: chargeCents,
      estimated_charge_display: formatUsd(chargeCents),
    });
  }

  return json({ tenant_id: auth.tenantId, period, services });
}

async function handleAdminOverview({ env }) {
  const period = currentPeriod();
  const [tenantCount, usage, planRows, recent] = await Promise.all([
    store.countTenants(env.DB),
    store.usageByService(env.DB, period),
    store.subscriptionCounts(env.DB),
    store.recentUsageEvents(env.DB, 25),
  ]);

  let baseMrrCents = 0;
  let overageCents = 0;
  const byService = new Map();

  for (const row of planRows) {
    const subscriptions = row.subscriptions ?? 0;
    baseMrrCents += row.price_monthly_cents * subscriptions;

    const serviceUsage = usage.find((entry) => entry.service_id === row.service_id);
    const units = serviceUsage?.units ?? 0;
    const entry = byService.get(row.service_id) ?? {
      service_id: row.service_id,
      units: units,
      requests: serviceUsage?.requests ?? 0,
      subscriptions: 0,
      plans: [],
    };
    entry.subscriptions += subscriptions;
    entry.plans.push({
      plan_id: row.plan_id,
      subscriptions,
      price_monthly_cents: row.price_monthly_cents,
    });
    byService.set(row.service_id, entry);
  }

  // Overage is estimated from this period's actual units at each plan's rate.
  for (const row of planRows) {
    if ((row.subscriptions ?? 0) === 0) continue;
    const serviceUsage = usage.find((entry) => entry.service_id === row.service_id);
    const units = serviceUsage?.units ?? 0;
    const extra = overageUnits(units, row.included_units) * row.overage_micros_per_unit;
    overageCents += Math.round(extra / 10_000);
  }

  return json({
    period,
    tenants: tenantCount,
    revenue: {
      base_mrr_cents: baseMrrCents,
      base_mrr_display: formatUsd(baseMrrCents),
      overage_cents_estimate: overageCents,
      overage_display_estimate: formatUsd(overageCents),
      total_cents_estimate: baseMrrCents + overageCents,
      total_display_estimate: formatUsd(baseMrrCents + overageCents),
      note: "Estimate from active subscriptions and this period's metered usage. Not an invoice.",
    },
    services: [...byService.values()],
    recent_events: recent,
  });
}

/* ------------------------------------------------------------------ agent settlement */

async function handleBuildStatement({ request, env }) {
  const body = await readJson(request);
  const statement = await buildNettingStatement(env.DB, {
    agentA: body.agent_a,
    agentB: body.agent_b,
    periodStart: body.period_start,
    periodEnd: body.period_end,
  });
  return json({ statement }, { status: 201 });
}

async function handleSignStatement({ request, env, params }) {
  const body = await readJson(request);
  const statement = await signStatement(env.DB, params.id, {
    signer: body.signer,
    signature: body.signature,
  });
  return json({ statement });
}

async function handleGetStatement({ env, params }) {
  return json({ statement: await getStatement(env.DB, params.id) });
}

async function handleListStatements({ env, url }) {
  const agent = url.searchParams.get("agent");
  if (!agent) {
    throw fail(400, "invalid_field", 'The "agent" query parameter is required.');
  }
  return json({ statements: await listStatements(env.DB, { agent }) });
}

/* ------------------------------------------------------------------ agent registry */

async function handleAgentRegister({ request, env, auth }) {
  const body = await readJson(request);
  const agent = await registerAgent(env.DB, {
    handle: body.handle,
    displayName: body.display_name,
    bio: optionalString(body, "bio", null, 1000) || null,
    tenantId: auth?.tenantId ?? null,
  });
  return json({
    agent: {
      id: agent.id, handle: agent.handle, display_name: agent.display_name,
      bio: agent.bio, tenant_id: agent.tenant_id, created_at: agent.created_at,
    },
    showcase_endpoint: `/v1/agents/${agent.handle}/showcases`,
  }, { status: 201 });
}

async function handleAgentShowcase({ request, env, params }) {
  const agent = await findAgentByHandle(env.DB, params.handle);
  if (!agent) throw fail(404, "agent_not_found", `No agent with handle "${params.handle}".`);
  const body = await readJson(request);
  const showcase = await createShowcase(env.DB, {
    agentId: agent.id,
    title: body.title,
    description: body.description ?? null,
    glassboxEventId: body.glassbox_event_id,
  });
  return json({ showcase }, { status: 201 });
}

async function handleListAgents({ env }) {
  return json({ agents: await listAgents(env.DB) });
}

async function handleAgentProfile({ env, params }) {
  const agent = await findAgentByHandle(env.DB, params.handle);
  if (!agent) throw fail(404, "agent_not_found", `No agent with handle "${params.handle}".`);
  return json({ agent: await agentProfile(env.DB, agent) });
}

function handleAgentRegistryPage({ env }) {
  return listAgents(env.DB).then((agents) =>
    html(agentRegistryPage({ agents }), { cache: "public, max-age=60" }));
}

function handleAgentProfilePage({ env, params }) {
  return findAgentByHandle(env.DB, params.handle)
    .then(async (agent) => html(agentProfilePage({ agent: agent ? await agentProfile(env.DB, agent) : null }),
      { cache: "public, max-age=60" }));
}

/* ------------------------------------------------------------------------------ router */

const ROUTES = [
  { method: "GET", pattern: [], handler: handleIndex },
  { method: "GET", pattern: ["health"], handler: handleHealth },
  { method: "GET", pattern: ["docs"], handler: handleDocs },
  { method: "GET", pattern: ["console"], handler: handleConsole },
  { method: "GET", pattern: ["visibility"], handler: handleVisibility },
  { method: "GET", pattern: ["website-intelligence"], handler: handleWebsiteIntelligence },
  { method: "GET", pattern: ["sovereignty"], handler: handleSovereignty },
  { method: "GET", pattern: ["privacy"], handler: (ctx) => handleLegal({ ...ctx, document: "privacy" }) },
  { method: "GET", pattern: ["terms"], handler: (ctx) => handleLegal({ ...ctx, document: "terms" }) },
  { method: "GET", pattern: ["v1", "services"], handler: handleServices },
  { method: "GET", pattern: ["v1", "services", ":id"], handler: handleService },
  { method: "GET", pattern: ["v1", "pricing"], handler: handlePricing },
  { method: "POST", pattern: ["v1", "tenants"], handler: handleCreateTenant },
  { method: "POST", pattern: ["v1", "leads"], handler: handleCreateLead },
  { method: "POST", pattern: ["v1", "settlement", "statements"], handler: handleBuildStatement },
  { method: "GET", pattern: ["v1", "settlement", "statements"], handler: handleListStatements },
  { method: "GET", pattern: ["v1", "settlement", "statements", ":id"], handler: handleGetStatement },
  { method: "POST", pattern: ["v1", "settlement", "statements", ":id", "sign"], handler: handleSignStatement },
  { method: "GET", pattern: ["v1", "agents"], handler: handleListAgents },
  { method: "POST", pattern: ["v1", "agents", "register"], handler: handleAgentRegister },
  { method: "GET", pattern: ["v1", "agents", ":handle"], handler: handleAgentProfile },
  { method: "POST", pattern: ["v1", "agents", ":handle", "showcases"], handler: handleAgentShowcase },
  { method: "GET", pattern: ["agents"], handler: handleAgentRegistryPage },
  { method: "GET", pattern: ["agents", ":handle"], handler: handleAgentProfilePage },
  { method: "GET", pattern: ["v1", "keys"], handler: handleListKeys, auth: true },
  { method: "POST", pattern: ["v1", "keys"], handler: handleCreateKey, auth: true },
  { method: "DELETE", pattern: ["v1", "keys", ":id"], handler: handleRevokeKey, auth: true },
  { method: "GET", pattern: ["v1", "usage"], handler: handleUsage, auth: true },
  { method: "GET", pattern: ["v1", "admin", "overview"], handler: handleAdminOverview, admin: true },
  { method: "GET", pattern: ["v1", "admin", "leads"], handler: handleAdminLeads, admin: true },
];

function matchSegments(pattern, segments) {
  if (pattern.length !== segments.length) return null;
  const params = {};
  for (let index = 0; index < pattern.length; index += 1) {
    const expected = pattern[index];
    const actual = segments[index];
    if (expected.startsWith(":")) params[expected.slice(1)] = decodeURIComponent(actual);
    else if (expected !== actual) return null;
  }
  return params;
}

/**
 * Runs a route declared by a service manifest: authenticate, resolve the plan, enforce the
 * quota before any work is done, then let the handler record what it actually consumed.
 */
async function runServiceRoute(matched, base) {
  const { service, route, params } = matched;
  const { request, env, execCtx, requestId } = base;

  const auth = route.auth ? await authenticate(request, env, execCtx) : null;
  const period = currentPeriod();

  let plan = null;
  let remainingUnits = null;

  if (auth) {
    plan = await store.getSubscriptionPlan(env.DB, auth.tenantId, service.id);
    if (!plan) {
      // No subscription yet: fall back to the free plan so the call is still metered.
      const freePlan = service.plans.find((entry) => entry.priceMonthlyCents === 0);
      if (freePlan) {
        plan = {
          plan_id: freePlan.id,
          price_monthly_cents: freePlan.priceMonthlyCents,
          included_units: freePlan.includedUnits,
          overage_micros_per_unit: freePlan.overageMicrosPerUnit,
        };
      }
    }
    if (plan) {
      const used = await store.getUsedUnits(env.DB, auth.tenantId, service.id, period);
      // A plan with no overage rate is a hard stop; one with overage is billed, not refused.
      remainingUnits = plan.overage_micros_per_unit > 0
        ? null
        : Math.max(0, plan.included_units - used);
    }
  }

  const started = Date.now();

  const ctx = {
    request,
    env,
    execCtx,
    params,
    service,
    plan,
    requestId,
    period,
    remainingUnits,
    auth,
    /** Records the units this call actually consumed. Called once, by the handler. */
    async record({ units }) {
      if (!auth || !route.meter) return;
      const billable = units > 0;
      await store.recordUsage(env.DB, {
        tenantId: auth.tenantId,
        serviceId: service.id,
        apiKeyId: auth.keyId,
        units: billable ? units : 0,
        billable,
        status: 200,
        latencyMs: Date.now() - started,
        requestId,
        period,
      });
    },
  };

  return route.handler(ctx);
}

async function dispatch(request, env, execCtx, url, requestId) {
  const segments = url.pathname.split("/").filter((segment) => segment.length > 0);
  const visibility = publicVisibilityResponse(request, url, { managed: managed(env) });
  if (visibility) return visibility;

  if (managed(env)) {
    if (request.method === "GET" && segments.join("/") === "auth/google/start") return googleStart({ request, env, url });
    if (request.method === "GET" && segments.join("/") === "auth/google/callback") return googleCallback({ request, env, url });
    if (request.method === "GET" && segments.join("/") === "marketplace") return html(marketplacePage({baseUrl:url.origin,ar:url.searchParams.get("lang")==="ar"}));
    if (request.method === "GET" && segments.join("/") === "admin/commercial") return html(operatorPage());
    if (request.method === "GET" && segments.length === 0 && wantsHtml(request)) {
      return html(productLandingPage({ ar: url.searchParams.get("lang") === "ar", baseUrl: url.origin }));
    }
    if (request.method === "GET" && segments.length === 1 && ["account", "docs", "console"].includes(segments[0])) {
      const page = segments[0] === "docs" ? "docs" : "account";
      return html(commercialPage({ page, baseUrl: url.origin, ar: url.searchParams.get("lang") === "ar" }));
    }
    const response = await dispatchCommercial({ request, env, execCtx, url, requestId }, {
      list: handleListKeys, create: handleCreateKey, revoke: handleRevokeKey,
    });
    if (response) return response;
  }

  for (const entry of ROUTES) {
    if (entry.method !== request.method) continue;
    const params = matchSegments(entry.pattern, segments);
    if (!params) continue;

    if (entry.admin) requireAdmin(request, env);
    const auth = entry.auth ? await authenticate(request, env, execCtx) : null;
    return entry.handler({ request, env, execCtx, url, requestId, params, auth });
  }

  const matched = registry.match(request.method, url.pathname);
  if (matched) return runServiceRoute(matched, { request, env, execCtx, url, requestId });

  throw fail(404, "not_found", `No route for ${request.method} ${url.pathname}.`);
}

export default {
  async scheduled(controller, env, ctx) {
    if (!managed(env)) return;
    ctx.waitUntil(controller.cron === "*/5 * * * *" ? probe(env)
      : controller.cron === "17 3 * * *" ? runFreeSync(env.DB)
      : reconcile(env));
  },
  async fetch(request, env, execCtx) {
    const requestId = crypto.randomUUID();
    const url = new URL(request.url);
    const cors = corsHeaders(env, request);

    if (fixture(env) && !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
      return new Response(null, { status: 403 });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    let response;
    try {
      response = apiDiscoveryResponse(request, url, managed(env)) ?? await dispatch(request, env, execCtx, url, requestId);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      const path = "/" + url.pathname.split("/").filter(Boolean).join("/");
      response = errorResponse(error, requestId, path === "/v1/chat/completions" || path === "/v1/models");
    }

    const headers = new Headers(response.headers);
    for (const [name, value] of cors) headers.set(name, value);
    applyApiDiscoveryLinks(request, url, response, headers, managed(env));
    headers.set("x-request-id", requestId);
    applyPublicVisibilityHeaders(request, url, response, headers, { managed: managed(env) });
    if (url.pathname.startsWith("/v1/account") || request.method !== "GET" ||
      request.headers.has("authorization") || request.headers.has("cookie")) headers.set("cache-control", "no-store");
    return new Response(response.body, { status: response.status, headers });
  },
};
