import { discoverTools, toolReceipt, toolsAccount, runTool } from "./marketplace-tools.js";
import { connectionAccount } from "./connections.js";
import { publicSkills, marketplaceAccount } from "./marketplace.js";
import { getPublicCatalog, getCatalogEntries } from "./catalog-store.js";
import { buildFreeCatalog } from "./free-models.js";
import { freeQuotaStatus, runFreeCompletion } from "./free-gateway.js";
import { adminFreeSources, decideFreeProvider, publicFreeProviders } from "./discovery/admin.js";
import { runFreeSync } from "./discovery/run.js";
import { currentPeriod, fail, json, optionalString, readJson, requireEmail, requireString } from "../lib/http.js";
import { requireAdmin, authenticate } from "../lib/auth.js";
import { accountSession, beginLogin, logout, sameOrigin, verifyLogin } from "./accounts.js";
import { membershipsRoute, sessionRoute, switchTenantRoute, tokenRoute, logoutRoute, revokeRoute } from "../identity/routes.js";
import { registerClient } from "../identity/auth.js";
import { complete, modelStatus, probe } from "./inference.js";
import { confirmFixtureTopup, createTopup, reconcilePayments, refundTopup, topupOptions, webhook } from "./payments.js";
import { paymentMode } from "./processors.js";
import { bodyJson, fixture, id, minimum, now, packages, PIASTRE, rate, s, voiceUrl } from "./shared.js";
import { invoicePdf, reconcileJobs } from "./zoho.js";
import { adminLaunch, customerLaunch, customerOffer, offerRow, currentOffer, liveLaunch, liveOfferReady } from "./launch.js";
import { walletInstructions, walletEnabled, reportWallet, walletAdmin } from "./manual-wallet.js";
import { websiteIntelligenceAccount } from "../website-intelligence/routes.js";
import { glassBoxRecorder, listAllGlassBoxEvents, listGlassBoxEvents } from "../sovereignty/glassbox.js";
import { SUPPORT_LIMITS, SUPPORT_SCOPES, grantSupportAccess, listAllSupportGrants, listSupportGrants, revokeSupportGrant } from "../sovereignty/support-access.js";
import { deploymentProfile, publicDeploymentOptions, setTenantDeployment, tenantDeployment } from "../sovereignty/deployment.js";
import { RETENTION_POLICY, purgeExpired } from "../sovereignty/retention.js";
import { integrationStatus } from "../integrations/registry.js";

export function managed(env) {
  return Boolean(env.COMMERCIAL_MODE) || fixture(env);
}

async function ensureEnvironment(env) {
  const mode = paymentMode(env);
  if (!mode) return;
  let row = await s(env.DB, "SELECT mode FROM commercial_environment WHERE singleton = 1").first();
  if (!row) {
    await s(env.DB, "INSERT OR IGNORE INTO commercial_environment VALUES (1, ?)", mode).run();
    row = await s(env.DB, "SELECT mode FROM commercial_environment WHERE singleton = 1").first();
  }
  if (row?.mode !== mode) throw fail(503, "environment_mismatch", "This deployment requires a database dedicated to its payment mode.");
}

export async function commercialStatus(env,tenantId) {
  const models = await modelStatus(env,tenantId);
  const processors = await topupOptions(env, models);
  return {
    mode: paymentMode(env) || "early-access",
    inference: models.some((model) => model.available) ? "available" : "unavailable",
    checkout: processors.length ? "available" : "unavailable",
    processors, models,
  };
}

export async function commercialPricing(env) {
  return {
    currency: "EGP", minimum_topup_piastres: minimum, package_piastres: packages,
    micros_per_egp: 1_000_000, ...(await commercialStatus(env)),
  };
}

async function dashboard(env, account) {
  const db = env.DB;
  const period = currentPeriod();
  const [wallet, usage, payments, tickets, status, spending, attention] = await Promise.all([
    s(db, "SELECT balance, reserved, monthly_limit FROM credit_wallets WHERE tenant_id = ?", account.id).first(),
    s(db, `SELECT model, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
      SUM(charge) AS charged_micros, COUNT(*) AS requests FROM inference_reservations
      WHERE tenant_id = ? AND period = ? AND state = 'settled' GROUP BY model`, account.id, period).all(),
    s(db, `SELECT p.id, p.piastres, p.provider, p.state, p.return_from_refund AS refunded_piastres,
      p.created_at, p.mode, j.state AS invoice_state, j.result AS invoice_result, r.state AS refund_state,
      CASE WHEN p.state = 'pending' THEN p.checkout_url END AS checkout_url
      FROM credit_topups p LEFT JOIN commercial_jobs j ON j.tenant_id = p.tenant_id AND j.id = 'invoice:' || p.id
      LEFT JOIN credit_refunds r ON r.topup_id = p.id AND r.tenant_id = p.tenant_id
      WHERE p.tenant_id = ? ORDER BY p.created_at DESC LIMIT 50`, account.id).all(),
    s(db, `SELECT id, state, result FROM commercial_jobs WHERE tenant_id = ? AND kind = 'ticket'
      ORDER BY id DESC LIMIT 25`, account.id).all(),
    commercialStatus(env,account.id),
    s(db, `SELECT COALESCE(SUM(CASE WHEN state = 'held' THEN ceiling ELSE charge END), 0) AS committed
      FROM inference_reservations WHERE tenant_id = ? AND period = ? AND state IN ('held','settled')`,
    account.id, period).first(),
    s(db, "SELECT 1 AS flag FROM credit_topups WHERE tenant_id = ? AND state = 'review' LIMIT 1", account.id).first(),
  ]);
  const launchRow = liveLaunch(env) ? await offerRow(env,account.id) : null;
  const launch = customerOffer(launchRow);
  if (liveLaunch(env)) {
    status.processors = await topupOptions(env, status.models, account.id);
    status.checkout = status.processors.length ? "available" : "unavailable";
    if (!(await liveOfferReady(env,account.id))) status.inference = "unavailable";
    if (launch?.state === "service_ready" && status.inference !== "available") launch.state = "suspended";
  }
  const available = wallet.balance - wallet.reserved;
  const activation = attention ? "under_review" : status.inference !== "available" ? "awaiting_provider" :
    available <= 0 ? "awaiting_credits" : spending.committed >= wallet.monthly_limit ? "spending_limit" : "active";
  return json({
    account: { ...account, verified: true, activation },
    launch_offer: launch,
    manual_wallet: walletInstructions(env,launchRow),
    wallet: { balance_micros: wallet.balance, reserved_micros: wallet.reserved,
      available_micros: Math.max(0, available), monthly_limit_micros: wallet.monthly_limit,
      monthly_committed_micros: spending.committed },
    period, usage: usage.results,
    topups: payments.results.map(({ invoice_result, ...entry }) => ({
      ...entry, invoice_number: invoice_result ? JSON.parse(invoice_result).invoice_number : null,
      invoice_download: entry.invoice_state === "done" && entry.mode !== "fixture"
        ? "/v1/account/topups/" + entry.id + "/invoice" : null,
    })),
    tickets: tickets.results.map(({ result, ...entry }) => ({
      ...entry, ticket_number: result ? JSON.parse(result).ticket_number : null,
    })),
    voice_url: voiceUrl, ...status,
  });
}

async function earlyAccess({ request, env }) {
  sameOrigin(request);
  const db = env.DB;
  await rate(db, "early:" + (request.headers.get("cf-connecting-ip") ?? "local"), 12, 900);
  const body = await bodyJson(request, 4096);
  const email = requireEmail(body);
  const name = optionalString(body, "name", "", 100);
  const interest = body.voice === true ? "hub-early-access-voice" : "hub-early-access";
  await s(db, `INSERT INTO leads (id, name, email, interest, message)
    SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS
      (SELECT 1 FROM leads WHERE email = ? AND interest = ?)`,
  id("lead_"), name, email, interest, body.locale === "ar" ? "ar" : "en", email, interest).run();
  return json({ received: true }, { status: 202 });
}

async function setLimit({ request, env, account }) {
  const { piastres } = await bodyJson(request, 4096);
  if (!Number.isSafeInteger(piastres) || piastres < 0 || piastres > 49900) {
    throw fail(400, "invalid_limit", "Enter a monthly limit between EGP 0 and EGP 499.");
  }
  const limit = piastres * PIASTRE;
  await s(env.DB, "UPDATE credit_wallets SET monthly_limit = ? WHERE tenant_id = ?", limit, account.id).run();
  return json({ monthly_limit_micros: limit });
}

async function ticket({ request, env, account }) {
  await rate(env.DB, "desk:" + account.id, 3, 86400);
  const body = await bodyJson(request, 16384);
  const subject = requireString(body, "subject", { maxLength: 120 });
  const message = requireString(body, "message", { maxLength: 4000 });
  const ticketId = id("ticket_");
  await s(env.DB, "INSERT INTO commercial_jobs (id, tenant_id, kind, payload) VALUES (?, ?, 'ticket', ?)",
    ticketId, account.id, JSON.stringify({ subject, message })).run();
  return json({ id: ticketId, state: "ready" }, { status: 202 });
}

async function voiceInterest({ env, account }) {
  await s(env.DB, `INSERT OR IGNORE INTO commercial_jobs (id, tenant_id, kind, payload)
    VALUES (?, ?, 'voice-interest', '')`, "voice:" + account.id, account.id).run();
  return json({ received: true, voice_url: voiceUrl }, { status: 202 });
}

async function funding({ request, env }) {
  const body = await bodyJson(request, 4096);
  const expires = body.confirmed_until;
  if (!["workers-ai", "compatible"].includes(body.provider) || !Number.isSafeInteger(expires) ||
    expires < 0 || expires > now() + 86400 * 7) {
    throw fail(400, "invalid_funding", "Provide a provider and a funding expiry within seven days, or zero to disable it.");
  }
  const db = env.DB;
  await db.batch([
    s(db, `INSERT INTO provider_funding VALUES (?, ?) ON CONFLICT(provider) DO UPDATE
      SET confirmed_until = excluded.confirmed_until`, body.provider, expires),
    s(db, "INSERT INTO audit_log (actor, action, detail) VALUES ('admin', 'provider.funding', ?)",
      JSON.stringify({ provider: body.provider, confirmed_until: expires })),
  ]);
  return json({ provider: body.provider, confirmed_until: expires });
}

async function reconciliationOverview(env) {
  const db = env.DB;
  const [topups, jobs, refunds, drift] = await Promise.all([
    s(db, "SELECT mode, provider, state, COUNT(*) AS total FROM credit_topups GROUP BY mode, provider, state").all(),
    s(db, "SELECT kind, state, COUNT(*) AS total FROM commercial_jobs GROUP BY kind, state").all(),
    s(db, "SELECT state, COUNT(*) AS total FROM credit_refunds GROUP BY state").all(),
    s(db, `SELECT COUNT(*) AS total FROM credit_wallets w WHERE balance <> COALESCE(
      (SELECT SUM(amount) FROM credit_ledger l WHERE l.tenant_id = w.tenant_id), 0)
      OR reserved <> COALESCE((SELECT SUM(ceiling) FROM inference_reservations i
        WHERE i.tenant_id = w.tenant_id AND state = 'held'), 0) + COALESCE(
      (SELECT SUM(piastres) * 10000 FROM credit_refunds r
        WHERE r.tenant_id = w.tenant_id AND state IN ('submitting','review')), 0)`).first(),
  ]);
  return { topups: topups.results, jobs: jobs.results, refunds: refunds.results, wallets_with_drift: drift.total };
}

export async function reconcile(env) {
  await ensureEnvironment(env);
  const db = env.DB;
  const timestamp = now();
  await s(db, "UPDATE inference_reservations SET state = 'released' WHERE state = 'held' AND expires_at <= ?", timestamp).run();
  const retention_purged = await purgeExpired(db, timestamp);
  return {
    payments_checked: await reconcilePayments(env),
    jobs_processed: await reconcileJobs(env),
    retention_purged,
  };
}

export async function dispatchCommercial(ctx, keyHandlers) {
  const { env, request, url, execCtx } = ctx;
  const path = "/" + url.pathname.split("/").filter(Boolean).join("/");
  const endpoint = request.method + " " + path;
  if (!path.startsWith("/v1/")) return null;
  if (endpoint === "GET /v1/catalog") {
    try { return json(await getPublicCatalog({ db: env.DB }),{headers:{"cache-control":"public, max-age=60"}}); }
    catch { throw fail(503,"catalog_unavailable","Model catalog is temporarily unavailable."); }
  }
  if (endpoint === "GET /v1/deployment-options") {
    return json(publicDeploymentOptions(env), { headers: { "cache-control": "public, max-age=300" } });
  }
  if (endpoint === "GET /v1/marketplace") return json({skills:publicSkills()});
  if (endpoint === "GET /v1/free/models") {
    const entries = await getCatalogEntries({ db: env.DB });
    const catalog = buildFreeCatalog(entries);
    return json({ ...catalog, verified_at: new Date().toISOString() }, { headers: { "cache-control": "public, max-age=60" } });
  }
  if (endpoint === "GET /v1/free/providers") {
    const type = url.searchParams.get("type");
    return json(await publicFreeProviders(env.DB, { freeAccessType: type }), { headers: { "cache-control": "public, max-age=60" } });
  }
  if (endpoint === "POST /v1/free/chat") {
    const account = await accountSession(request, env);
    await rate(env.DB, "free-chat:" + account.id, 20, 60);
    const entries = await getCatalogEntries({ db: env.DB });
    const result = await runFreeCompletion({ env, tenantId: account.id, userId: account.email, body: await readJson(request), entries });
    return json(result, { headers: { "cache-control": "no-store" } });
  }
  if (endpoint === "GET /v1/free/quota") {
    const account = await accountSession(request, env);
    return json(await freeQuotaStatus(env.DB, { tenantId: account.id, userId: account.email, env }), { headers: { "cache-control": "no-store" } });
  }
  // Central authentication contract. Identity and tenant context only - no inference or billing.
  if (endpoint === "POST /v1/auth/token") return tokenRoute(ctx);
  if (endpoint === "GET /v1/auth/session") return sessionRoute(ctx);
  if (endpoint === "GET /v1/auth/memberships") return membershipsRoute(ctx);
  if (endpoint === "POST /v1/auth/tenant") return switchTenantRoute(ctx);
  if (endpoint === "POST /v1/auth/logout") return logoutRoute(ctx);
  if (endpoint === "POST /v1/auth/revoke") return revokeRoute(ctx);
  await ensureEnvironment(env);
  switch (endpoint) {
    case "GET /v1/tools": {
      const auth=await authenticate(request,env,execCtx);
      return json({tools:await discoverTools(env,auth)},{headers:{"cache-control":"no-store"}});
    }
    case "GET /v1/tools/receipt": {
      const auth=await authenticate(request,env,execCtx);
      return toolReceipt(env,auth,url.searchParams.get("receipt_id"));
    }
    case "POST /v1/tools/call": {
      const auth=await authenticate(request,env,execCtx);
      const glassbox=glassBoxRecorder(env.DB,{tenantId:auth.tenantId,actorType:"customer",actorRef:auth.keyId});
      return runTool({...ctx,auth,glassbox});
    }
    case "GET /v1/models": {
      const auth = await authenticate(request, env, execCtx);
      const models = liveLaunch(env) && !(await liveOfferReady(env, auth.tenantId)) ? [] : await modelStatus(env,auth.tenantId);
      return json({ object: "list", data: models.filter((entry) => entry.available).map(({ id }) => ({
        id, object: "model", created: 0, owned_by: "mizan-ai-hub",
      })) });
    }
    case "POST /v1/chat/completions":
    case "POST /v1/ai/chat/completions": {
      const auth = await authenticate(request, env, execCtx);
      return complete({ ...ctx, auth, legacy: path.startsWith("/v1/ai/") });
    }
    case "GET /v1/status": return json(await commercialStatus(env));
    case "GET /v1/pricing": return json(await commercialPricing(env));
    case "POST /v1/early-access": return earlyAccess(ctx);
    case "POST /v1/tenants":
    case "POST /v1/account/login": return beginLogin(ctx);
    case "POST /v1/account/verify": return verifyLogin(ctx);
    case "POST /v1/account/logout": return logout(ctx);
  }
  if (path.startsWith("/v1/webhooks/") && request.method === "POST") {
    return webhook({ ...ctx, provider: path.split("/")[3] });
  }
  if (path.startsWith("/v1/admin/free-sources")) {
    requireAdmin(request, env);
    if (endpoint === "GET /v1/admin/free-sources") return json(await adminFreeSources(env.DB), { headers: { "cache-control": "no-store" } });
    if (endpoint === "POST /v1/admin/free-sources/sync") {
      const results = await runFreeSync(env.DB);
      return json({ results }, { headers: { "cache-control": "no-store" } });
    }
    const decision = /^\/v1\/admin\/free-sources\/([^/]+)$/.exec(path);
    if (decision && request.method === "POST") {
      const body = await readJson(request);
      return json(await decideFreeProvider(env.DB, decodeURIComponent(decision[1]), { action: body.action, note: body.note }), { headers: { "cache-control": "no-store" } });
    }
    throw fail(404, "not_found", "No such admin route.");
  }
  if (path.startsWith("/v1/admin/auth-clients")) {
    requireAdmin(request, env);
    if (endpoint === "GET /v1/admin/auth-clients") {
      const { results } = await s(env.DB, "SELECT id, name, product, redirect_uris, status FROM mizan_auth_clients ORDER BY id").all();
      return json({ clients: results }, { headers: { "cache-control": "no-store" } });
    }
    if (endpoint === "POST /v1/admin/auth-clients") {
      const body = await readJson(request);
      return json(await registerClient(env, { id: body.id, name: body.name, product: body.product, redirectUris: body.redirect_uris }), { headers: { "cache-control": "no-store" } });
    }
    throw fail(404, "not_found", "No such admin route.");
  }
  if (path.startsWith("/v1/admin/commercial/")) {
    requireAdmin(request, env);
    if (endpoint === "GET /v1/admin/commercial/accounts") {
      const {results}=await s(env.DB,"SELECT a.tenant_id,a.email FROM commercial_accounts a JOIN tenants t ON t.id=a.tenant_id WHERE t.status='active' ORDER BY a.tenant_id LIMIT 100").all();
      return json({accounts:results},{headers:{"cache-control":"no-store"}});
    }
    if (endpoint === "GET /v1/admin/commercial/launch") {
      const tenant=url.searchParams.get("tenant_id"), cycle=url.searchParams.get("cycle_id");
      const o=tenant?await offerRow(env,tenant,cycle):null;
      const wallet=o?.payment_provider==="manual-wallet" ? await s(env.DB,"SELECT provider_order AS reported_reference,state,piastres FROM credit_topups WHERE id=?",o.payment_id).first():null;
      const {results}=await s(env.DB,"SELECT id,tenant_id,state,revision FROM launch_cycle WHERE closed_at IS NULL ORDER BY tenant_id LIMIT 100").all();
      const pools=(await s(env.DB,"SELECT p.id,p.budget_micros,p.valid_until,COALESCE(SUM(c.budget_micros),0) AS allocated_micros FROM launch_provider_pool p LEFT JOIN launch_cycle c ON c.pool_id=p.id GROUP BY p.id ORDER BY p.created_at DESC LIMIT 100").all()).results;
      // Operator-only diagnostics; never return the wallet secret or upstream credentials.
      const wallet_readiness = {
        live_mode: liveLaunch(env),
        wallet_flag_enabled: env.MANUAL_WALLET_ENABLED === "true",
        wallet_number_present: Boolean(env.MANUAL_WALLET_NUMBER),
        wallet_number_format_valid: /^01[0125]\d{8}$/.test(env.MANUAL_WALLET_NUMBER || ""),
        wallet_config_ready: walletEnabled(env),
        offer_selected: Boolean(o),
        offer_catalog_matches: Boolean(o && currentOffer(env,o)),
        offer_accepted: o?.state === "accepted",
        offer_not_expired: Boolean(o && o.activation_deadline > now()),
        existing_payment: Boolean(o?.payment_id),
        instructions_available: Boolean(walletInstructions(env,o)),
      };
      return json({offer:customerOffer(o),tenant_id:o?.tenant_id??null,manual_wallet_report:wallet,wallet_readiness,cycles:results,pools},{headers:{"cache-control":"no-store"}});
    }
    if (endpoint === "POST /v1/admin/commercial/wallet/confirm") return walletAdmin(ctx,"confirm");
    if (endpoint === "POST /v1/admin/commercial/wallet/refund") return walletAdmin(ctx,"refund");
    if (endpoint === "POST /v1/admin/commercial/launch") return adminLaunch(ctx);
    if (endpoint === "GET /v1/admin/commercial/glassbox-outbox") {
      const {results} = await s(env.DB,"SELECT payload FROM launch_glassbox_outbox ORDER BY created_at,event_id LIMIT 100").all();
      return json({events:results.map(row=>JSON.parse(row.payload))});
    }
    if (endpoint === "GET /v1/admin/commercial/overview") return json(await reconciliationOverview(env));
    if (endpoint === "GET /v1/admin/commercial/sovereignty") {
      const options=publicDeploymentOptions(env);
      return json({deployment:deploymentProfile(env),integration:integrationStatus(env),
        options:options.options.map(({id,available,zero_access,air_gapped})=>({id,available,zero_access,air_gapped})),
        claims:options.claims,retention:RETENTION_POLICY,support_scopes:SUPPORT_SCOPES,
        content_access:{customer_content:false,credentials:false,prompts:false,tool_arguments:false,tool_results:false}},
      {headers:{"cache-control":"no-store"}});
    }
    if (endpoint === "GET /v1/admin/commercial/support-access") {
      return json({scopes:SUPPORT_SCOPES,limits:SUPPORT_LIMITS,grants:await listAllSupportGrants(env.DB)},
        {headers:{"cache-control":"no-store"}});
    }
    if (endpoint === "GET /v1/admin/commercial/glassbox") {
      return json({events:await listAllGlassBoxEvents(env.DB)},{headers:{"cache-control":"no-store"}});
    }
    if (endpoint === "POST /v1/admin/commercial/probe") return json({ checks: await probe(env,await bodyJson(request,4096)) });
    if (endpoint === "POST /v1/admin/commercial/funding") return funding(ctx);
    if (endpoint === "POST /v1/admin/commercial/reconcile") return json(await reconcile(env));
    const refund = /^\/v1\/admin\/commercial\/topups\/(top_[a-f0-9]{32})\/refund$/.exec(path);
    if (request.method === "POST" && refund) return refundTopup({ ...ctx, topupId: refund[1] });
    const supportRevoke = /^\/v1\/admin\/commercial\/support-access\/(sup_[a-f0-9]{24})\/revoke$/.exec(path);
    if (request.method === "POST" && supportRevoke) {
      const row = await s(env.DB, "SELECT tenant_id FROM support_access_grants WHERE id = ?", supportRevoke[1]).first();
      if (!row) throw fail(404, "support_grant_not_found", "Support grant not found.");
      const glassbox = glassBoxRecorder(env.DB, { tenantId: row.tenant_id, actorType: "operator", actorRef: "admin" });
      return json(await revokeSupportGrant(env.DB, { tenantId: row.tenant_id, grantId: supportRevoke[1], glassbox }));
    }
  }
  if (path === "/v1/keys" || path.startsWith("/v1/keys/")) {
    if (request.method === "GET") return null;
    const auth = await authenticate(request, env, execCtx);
    if (await s(env.DB, "SELECT 1 FROM commercial_accounts WHERE tenant_id = ?", auth.tenantId).first()) {
      throw fail(403, "session_required", "Sign in to the customer dashboard to manage keys.");
    }
    return null;
  }
  if (!path.startsWith("/v1/account")) return null;
  if (request.method !== "GET") sameOrigin(request);
  const account = await accountSession(request, env);
  const auth = { tenantId: account.id, keyId: "verified-session",
    mode: ["sandbox", "fixture"].includes(paymentMode(env)) ? "test" : "live" };
  const glassbox = glassBoxRecorder(env.DB, { tenantId: account.id, actorType: "customer", actorRef: "verified-session" });
  const args = { ...ctx, account, auth, glassbox };
  switch (endpoint) {
    case "GET /v1/account/tools":
    case "POST /v1/account/tools":
    case "DELETE /v1/account/tools": return toolsAccount(args,request.method);
    case "GET /v1/account/connections": return connectionAccount(args,"list");
    case "POST /v1/account/connections/connect": return connectionAccount(args,"connect");
    case "POST /v1/account/connections/complete": return connectionAccount(args,"complete");
    case "POST /v1/account/connections/revoke": return connectionAccount(args,"revoke");
    case "GET /v1/account/sovereignty": {
      const [deployment, grants] = await Promise.all([
        tenantDeployment(env.DB, account.id, env),
        listSupportGrants(env.DB, account.id),
      ]);
      return json({
        principle: "AI Freedom. Customer Control. Verifiable Accountability.",
        deployment,
        integration: integrationStatus(env),
        retention: RETENTION_POLICY,
        support_access: { scopes: SUPPORT_SCOPES, limits: SUPPORT_LIMITS, grants },
        glassbox: await listGlassBoxEvents(env.DB, { tenantId: account.id, limit: 25 }),
        content_access: { customer_content: false, credentials: false, prompts: false,
          tool_arguments: false, tool_results: false },
      }, { headers: { "cache-control": "no-store" } });
    }
    case "GET /v1/account/support-access":
      return json({ scopes: SUPPORT_SCOPES, limits: SUPPORT_LIMITS, grants: await listSupportGrants(env.DB, account.id) },
        { headers: { "cache-control": "no-store" } });
    case "POST /v1/account/support-access": {
      const body = await bodyJson(request, 4096);
      const grant = await grantSupportAccess(env.DB, { tenantId: account.id, grantedBy: "verified-session",
        glassbox, scope: body.scope, reason: body.reason, operatorRef: body.operator_ref, expiresIn: body.expires_in });
      return json({ grant }, { status: 201 });
    }
    case "GET /v1/account/glassbox":
      return json({ events: await listGlassBoxEvents(env.DB, { tenantId: account.id }) },
        { headers: { "cache-control": "no-store" } });
    case "GET /v1/account/marketplace":
    case "POST /v1/account/marketplace":
    case "DELETE /v1/account/marketplace": return marketplaceAccount(args,request.method);
    case "GET /v1/account": return dashboard(env, account);
    case "POST /v1/account/launch/wallet-report": return reportWallet(args);
    case "POST /v1/account/launch/accept": return customerLaunch(args, "accept");
    case "POST /v1/account/launch/cancel": return customerLaunch(args, "cancel");
    case "POST /v1/account/limit": return setLimit(args);
    case "POST /v1/account/topups": return createTopup(args);
    case "POST /v1/account/topups/fixture-confirm": return confirmFixtureTopup(args);
    case "POST /v1/account/support": return ticket(args);
    case "POST /v1/account/voice-interest": return voiceInterest(args);
    case "GET /v1/account/keys": return keyHandlers.list(args);
    case "POST /v1/account/keys":
      await rate(env.DB, "keys:" + account.id, 12, 3600);
      return keyHandlers.create(args);
  }
  const download = /^\/v1\/account\/topups\/(top_[a-f0-9]{32})\/invoice$/.exec(path);
  if (request.method === "GET" && download) return invoicePdf(env, account, download[1]);
  const key = /^\/v1\/account\/keys\/(key_[a-f0-9]{24})$/.exec(path);
  if (request.method === "DELETE" && key) return keyHandlers.revoke({ ...args, params: { id: key[1] } });
  const supportGrant = /^\/v1\/account\/support-access\/(sup_[a-f0-9]{24})$/.exec(path);
  if (request.method === "DELETE" && supportGrant) {
    return json(await revokeSupportGrant(env.DB, { tenantId: account.id, grantId: supportGrant[1], glassbox }));
  }
  if (request.method === "POST" && path === "/v1/account/sovereignty/deployment") {
    const body = await bodyJson(request, 4096);
    return json({ deployment: await setTenantDeployment(env.DB, { tenantId: account.id,
      mode: body.mode, provider: body.provider ?? "none", region: body.region ?? null,
      keyCustody: body.key_custody ?? "provider-managed", glassbox }, env) });
  }
  if (path === "/v1/account/website-intelligence" || path.startsWith("/v1/account/website-intelligence/")) {
    if (!["GET", "POST"].includes(request.method)) throw fail(405, "method_not_allowed", "Method not allowed.");
    return websiteIntelligenceAccount(args, request.method,
      path.split("/").slice(4).filter(Boolean));
  }
  return null;
}
