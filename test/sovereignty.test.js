import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { previewRuntime } from "../scripts/preview-runtime.mjs";
import {
  connectedAccountReference, glassBoxRecorder, listAllGlassBoxEvents, listGlassBoxEvents,
  projectGlassBoxEvent, recordGlassBoxEvent,
} from "../src/sovereignty/glassbox.js";
import {
  containsCredentialMaterial, metadataOnly, redactText, sanitizeError,
} from "../src/sovereignty/redaction.js";
import {
  SUPPORT_LIMITS, grantSupportAccess, listSupportGrants,
  revokeSupportGrant, useSupportGrant, validateSupportGrant,
} from "../src/sovereignty/support-access.js";
import {
  DEPLOYMENT_MODES, publicDeploymentOptions, setTenantDeployment, tenantDeployment,
} from "../src/sovereignty/deployment.js";
import { RETENTION_POLICY, purgeExpired } from "../src/sovereignty/retention.js";
import { defineIntegrationProvider } from "../src/integrations/contract.js";
import { composioBaseUrl, composioDescriptor, composioSafeLink } from "../src/integrations/composio.js";
import { integrationProvider, integrationStatus } from "../src/integrations/registry.js";
import { sovereigntyPage } from "../src/web/sovereignty.js";
import { toolCatalog } from "../src/commercial/marketplace-tools.js";

const preview = await previewRuntime();
after(() => preview.runtime.dispose());

let sequence = 0;
async function tenant(name = "Tenant") {
  const id = `ten_test${String(++sequence).padStart(16, "0")}`;
  await preview.db.prepare("INSERT INTO tenants (id, slug, name, email) VALUES (?, ?, ?, ?)")
    .bind(id, `slug-${sequence}`, name, `${sequence}@example.test`).run();
  return id;
}

const seconds = () => Math.floor(Date.now() / 1000);

test("Glass Box stores metadata only and hashes provider references", async () => {
  const tenantId = await tenant("Glass Box");
  const recorder = glassBoxRecorder(preview.db, { tenantId, actorType: "customer", actorRef: "key_test" });
  const providerAccount = "ca_provider_secret_account_id";
  const ref = await connectedAccountReference(tenantId, providerAccount);
  assert.match(ref, /^ca_[a-f0-9]{24}$/);
  assert.notEqual(ref, providerAccount);

  const event = await recorder.record({
    event: "tool.succeeded", status: "succeeded", tool_id: "gmail-profile", provider: "composio",
    permission_scope: "tool:execute", resource_units: 1, connected_account_ref: ref,
    // None of these may reach storage.
    prompt: "private prompt", arguments: { query: "private" }, result: { emailAddress: "a@b.test" },
    access_token: "ya29.secret-token-value", messages: [{ role: "user", content: "private" }],
  });
  assert.match(event.evidence_hash, /^sha256:[a-f0-9]{64}$/);

  const row = await preview.db.prepare("SELECT * FROM glassbox_events WHERE id = ?").bind(event.id).first();
  assert.equal(row.tenant_id, tenantId);
  assert.equal(row.connected_account_ref, ref);
  assert.equal(row.status, "succeeded");
  assert.equal(row.resource_units, 1);
  assert.ok(row.evidence_hash);
  const serialized = JSON.stringify(row);
  assert.doesNotMatch(serialized, /private prompt|private|secret-token|a@b\.test/);
  assert.equal(containsCredentialMaterial(row), false);
  assert.equal(Object.hasOwn(row, "prompt"), false);
});

test("Glass Box rejects non-allowlisted events and drops unknown fields", () => {
  assert.throws(() => projectGlassBoxEvent({
    event: "model.prompt", actor_type: "customer", status: "succeeded",
  }), TypeError);
  const projected = projectGlassBoxEvent({
    event: "tool.denied", actor_type: "customer", status: "denied",
    tool_id: "gmail-profile", prompt: "never", arbitrary: { nested: true },
  });
  assert.deepEqual(Object.keys(projected).sort(), [
    "actor_ref", "actor_type", "connected_account_ref", "error_code", "event", "evidence_hash",
    "permission_scope", "provider", "resource_ref", "resource_units", "skill_id", "status", "tool_id",
  ]);
  assert.equal(projected.event, "tool.denied");
});

test("Glass Box reads are tenant scoped, while the operator view stays metadata only", async () => {
  const a = await tenant("A");
  const b = await tenant("B");
  await recordGlassBoxEvent(preview.db, { tenantId: a, event: "tool.started", actor_type: "customer", status: "started", tool_id: "text-stats" });
  await recordGlassBoxEvent(preview.db, { tenantId: b, event: "tool.started", actor_type: "customer", status: "started", tool_id: "json-format" });

  const aEvents = await listGlassBoxEvents(preview.db, { tenantId: a });
  assert.equal(aEvents.length, 1);
  assert.equal(aEvents[0].tool_id, "text-stats");
  const all = await listAllGlassBoxEvents(preview.db);
  assert.ok(all.every((row) => !("prompt" in row) && !("result" in row) && !("arguments" in row)));
});

test("Support access is scoped, expiring, revocable and tenant isolated", async () => {
  const a = await tenant("Support A");
  const b = await tenant("Support B");
  const recorder = glassBoxRecorder(preview.db, { tenantId: a, actorType: "customer", actorRef: "verified-session" });

  const grant = await grantSupportAccess(preview.db, {
    tenantId: a, grantedBy: "verified-session", glassbox: recorder,
    scope: "integration_status", reason: "Investigating a connection error", operatorRef: "mizan-support",
    expiresIn: 3600,
  });
  assert.match(grant.id, /^sup_[a-f0-9]{24}$/);
  assert.equal((await listSupportGrants(preview.db, a))[0].active, true);
  assert.deepEqual(await listSupportGrants(preview.db, b), []);

  await assert.rejects(grantSupportAccess(preview.db, {
    tenantId: a, grantedBy: "verified-session", scope: "tool_results",
    reason: "Read the customer's tool results", operatorRef: "mizan-support",
  }), { status: 400 });
  assert.throws(() => validateSupportGrant({
    scope: "technical_diagnostics", reason: "short", operatorRef: "mizan-support",
  }), { status: 400 });
  assert.throws(() => validateSupportGrant({
    scope: "technical_diagnostics", reason: "Valid reason for access", operatorRef: "mizan-support",
    expiresIn: SUPPORT_LIMITS.maxSeconds + 1,
  }), { status: 400 });

  await useSupportGrant(preview.db, {
    tenantId: a, grantId: grant.id, scope: "integration_status", operatorRef: "mizan-support",
    glassbox: glassBoxRecorder(preview.db, { tenantId: a, actorType: "operator", actorRef: "mizan-support" }),
  });
  const accessed = await preview.db.prepare("SELECT event, permission_scope, actor_type FROM glassbox_events WHERE tenant_id = ? AND event = 'support.accessed'").bind(a).first();
  assert.equal(accessed.permission_scope, "integration_status");
  assert.equal(accessed.actor_type, "operator");

  await assert.rejects(revokeSupportGrant(preview.db, { tenantId: b, grantId: grant.id }), { status: 404 });
  await revokeSupportGrant(preview.db, { tenantId: a, grantId: grant.id });
  await assert.rejects(useSupportGrant(preview.db, {
    tenantId: a, grantId: grant.id, scope: "integration_status", operatorRef: "mizan-support",
  }), { status: 403 });

  const expired = await grantSupportAccess(preview.db, {
    tenantId: a, grantedBy: "verified-session", scope: "billing",
    reason: "Checking an invoice discrepancy", operatorRef: "mizan-support", expiresIn: 900,
  });
  await preview.db.prepare("UPDATE support_access_grants SET expires_at = ? WHERE id = ?")
    .bind(seconds() - 1, expired.id).run();
  await assert.rejects(useSupportGrant(preview.db, {
    tenantId: a, grantId: expired.id, scope: "billing", operatorRef: "mizan-support",
  }), { status: 403 });
});

test("Retention purge removes expired metadata and keeps active records", async () => {
  const tenantId = await tenant("Retention");
  const now = seconds();
  const old = now - RETENTION_POLICY.glassbox_events.seconds - 10;
  await recordGlassBoxEvent(preview.db, { tenantId, event: "tool.started", actor_type: "system", status: "started" });
  await preview.db.prepare("UPDATE glassbox_events SET created_at = ? WHERE tenant_id = ?").bind(old, tenantId).run();
  await recordGlassBoxEvent(preview.db, { tenantId, event: "tool.succeeded", actor_type: "system", status: "succeeded" });

  await grantSupportAccess(preview.db, {
    tenantId, grantedBy: "verified-session", scope: "billing",
    reason: "Old expired support grant", operatorRef: "mizan-support", expiresIn: 900,
  });
  await preview.db.prepare("UPDATE support_access_grants SET expires_at = ? WHERE tenant_id = ?")
    .bind(now - RETENTION_POLICY.support_access_grants.seconds - 10, tenantId).run();
  await grantSupportAccess(preview.db, {
    tenantId, grantedBy: "verified-session", scope: "account_metadata",
    reason: "Active support grant", operatorRef: "mizan-support", expiresIn: 3600,
  });

  await preview.db.prepare(`INSERT INTO marketplace_tool_runs
    (id, tenant_id, tool_id, version, provider, day, status, created_at)
    VALUES (?, ?, 'text-stats', '1', 'native', 1, 'succeeded', ?)`)
    .bind("tool_old", tenantId, now - RETENTION_POLICY.marketplace_tool_runs.seconds - 10).run();
  await preview.db.prepare(`INSERT INTO marketplace_tool_runs
    (id, tenant_id, tool_id, version, provider, day, status, created_at)
    VALUES (?, ?, 'text-stats', '1', 'native', 1, 'succeeded', ?)`)
    .bind("tool_new", tenantId, now).run();

  const purged = await purgeExpired(preview.db, now);
  assert.ok(purged.glassbox_events >= 1);
  assert.ok(purged.support_access_grants >= 1);
  assert.ok(purged.marketplace_tool_runs >= 1);
  const remainingBox = await preview.db.prepare("SELECT COUNT(*) AS total FROM glassbox_events WHERE tenant_id = ?").bind(tenantId).first();
  assert.equal(remainingBox.total, 1);
  const remainingGrants = await listSupportGrants(preview.db, tenantId);
  assert.equal(remainingGrants.length, 1);
  assert.equal(remainingGrants[0].active, true);
  const remainingRuns = await preview.db.prepare("SELECT COUNT(*) AS total FROM marketplace_tool_runs WHERE id = 'tool_new'").first();
  assert.equal(remainingRuns.total, 1);
});

test("Deployment options are honest and BYOC stays gated until approved", async () => {
  const open = publicDeploymentOptions({});
  assert.ok(open.options.length >= 4);
  assert.ok(open.options.every((option) => option.zero_access === false && option.air_gapped === false));
  assert.equal(open.options.find((option) => option.id === "byoc").available, false);
  assert.match(DEPLOYMENT_MODES.byoc.limitations.join(" "), /not air-gapped/i);

  const approved = publicDeploymentOptions({ BYOC_ENABLED: "true", BYOC_TERMS_APPROVED: "true" });
  assert.equal(approved.options.find((option) => option.id === "byoc").available, true);

  const tenantId = await tenant("Deployment");
  await assert.rejects(setTenantDeployment(preview.db, {
    tenantId, mode: "byoc", provider: "composio", region: "eu-west-1", keyCustody: "customer-managed",
  }, {}), { status: 409 });
  await assert.rejects(setTenantDeployment(preview.db, {
    tenantId, mode: "mizan-managed", provider: "composio", keyCustody: "customer-managed",
  }, {}), { status: 400 });

  await assert.rejects(setTenantDeployment(preview.db, {
    tenantId, mode: "byoc", provider: "composio", region: "eu-west-1", keyCustody: "customer-managed",
  }, { BYOC_ENABLED: "true", BYOC_TERMS_APPROVED: "true" }), { status: 409 });

  const saved = await setTenantDeployment(preview.db, {
    tenantId, mode: "byoc", provider: "composio", region: "eu-west-1", keyCustody: "customer-managed",
  }, {
    BYOC_ENABLED: "true", BYOC_TERMS_APPROVED: "true",
    COMPOSIO_BASE_URL: "https://composio.customer.example/api/v3.1",
  });
  assert.equal(saved.mode, "byoc");
  assert.equal(saved.zero_access, false);
  assert.equal((await tenantDeployment(preview.db, tenantId, {})).region, "eu-west-1");
});

test("Redaction removes credentials and never returns provider error details", () => {
  const raw = "Authorization: Bearer abcdefghijklmnop token=sk_live_1234567890 ya29.google-token";
  const redacted = redactText(raw);
  assert.doesNotMatch(redacted, /abcdefghijklmnop|sk_live_1234567890|ya29\.google-token/);
  assert.match(redacted, /\[redacted\]/);
  assert.equal(containsCredentialMaterial(raw), true);
  assert.equal(containsCredentialMaterial(redacted), false);

  const error = Object.assign(new Error("provider body: secret sk_live_1234567890"), {
    code: "tool_failed", status: 502,
  });
  assert.deepEqual(sanitizeError(error), { code: "tool_failed", status: 502 });
  assert.deepEqual(sanitizeError(new Error("boom")), { code: "internal_error", status: 500 });

  const projected = metadataOnly({ tool_id: "gmail-profile", prompt: "secret", result: { a: 1 } },
    ["tool_id", "prompt", "result"]);
  assert.deepEqual(projected, { tool_id: "gmail-profile", prompt: "secret" });
});

test("Integration providers are replaceable, fail closed and never claim zero access", async () => {
  const none = integrationProvider({ ENVIRONMENT: "production" });
  assert.equal(none.id, "none");
  await assert.rejects(none.adapter.execute("GMAIL_GET_PROFILE", {}), { status: 503 });

  const local = integrationProvider({ ENVIRONMENT: "local-preview" });
  assert.equal(local.id, "local");
  assert.equal(local.descriptor.zeroAccess, false);

  assert.equal(composioDescriptor.zeroAccess, false);
  assert.equal(composioDescriptor.airGapped, false);
  assert.deepEqual([...composioDescriptor.byocClouds], ["aws", "gcp", "azure"]);
  assert.equal(composioDescriptor.customerManagedKeys, true);
  assert.ok(composioDescriptor.mandatoryDependencies.some((entry) => entry.service === "Composio API"));

  assert.throws(() => defineIntegrationProvider({
    id: "liar", name: "Liar", deploymentModes: ["mizan-managed"], zeroAccess: true, airGapped: true,
    credentialCustody: "none", capabilities: [],
  }), TypeError);

  const status = integrationStatus({
    ENVIRONMENT: "production", COMPOSIO_API_KEY: "sk_live_never_return_me",
    COMPOSIO_CONNECTIONS_ENABLED: "true", COMPOSIO_CALLBACK_VERIFIER_CONFIGURED: "true",
  });
  assert.equal(status.provider, "composio");
  assert.equal(status.api_key_configured, true);
  assert.doesNotMatch(JSON.stringify(status), /never_return_me/);
  const catalog = JSON.stringify(toolCatalog({
    COMPOSIO_API_KEY: "sk_live_never_return_me", COMPOSIO_CONNECTIONS_ENABLED: "true",
    COMPOSIO_CALLBACK_VERIFIER_CONFIGURED: "true", COMPOSIO_AUTH_CONFIGS: '{"gmail":"ac_gmail"}',
    COMPOSIO_TOOLS_ENABLED: "true", COMPOSIO_GMAIL_PROFILE_VERSION: "20251111_00",
    COMPOSIO_TOOL_DAILY_LIMIT: "10",
  }));
  assert.doesNotMatch(catalog, /never_return_me/);
});

test("Mizan Core inference does not import the integration provider", async () => {
  const source = await readFile(new URL("../src/commercial/inference.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /composio/i);
});

test("Sovereignty HTTP surfaces: public options, session isolation and admin metadata", async () => {
  let cookie = "";
  const call = async (path, { method = "GET", body, headers = {} } = {}) => {
    const response = await preview.runtime.dispatchFetch(preview.origin + path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(method === "GET" ? {} : { origin: preview.origin }),
        ...(cookie ? { cookie } : {}), ...headers,
      },
    });
    if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
    const text = await response.text();
    return {
      status: response.status, headers: response.headers,
      data: response.headers.get("content-type")?.includes("application/json") ? JSON.parse(text) : text,
    };
  };
  const signIn = async (email) => {
    cookie = "";
    const login = await call("/v1/account/login", { method: "POST", body: { email, locale: "en" } });
    assert.equal(login.status, 202, JSON.stringify(login.data));
    const token = new URLSearchParams(new URL(login.data.fixture_verification_url).hash.slice(1)).get("verify");
    assert.equal((await call("/v1/account/verify", { method: "POST", body: { token } })).status, 200);
  };

  const options = await call("/v1/deployment-options");
  assert.equal(options.status, 200);
  assert.ok(options.data.options.every((option) => option.zero_access === false && option.air_gapped === false));

  await signIn("sovereignty-a@example.test");
  const me = await call("/v1/account/sovereignty");
  assert.equal(me.status, 200);
  assert.equal(me.data.deployment.mode, "mizan-managed");
  assert.equal(me.data.retention.customer_content.seconds, 0);
  assert.equal(me.data.content_access.prompts, false);
  assert.doesNotMatch(JSON.stringify(me.data), new RegExp(preview.bindings.API_KEY_PEPPER));

  const grant = await call("/v1/account/support-access", {
    method: "POST",
    body: { scope: "integration_status", reason: "Investigating a connection error", operator_ref: "mizan-support", expires_in: 3600 },
  });
  assert.equal(grant.status, 201, JSON.stringify(grant.data));
  const grantId = grant.data.grant.id;

  const contentGrant = await call("/v1/account/support-access", {
    method: "POST",
    body: { scope: "tool_results", reason: "Reading the customer's tool results", operator_ref: "mizan-support" },
  });
  assert.equal(contentGrant.status, 400);

  await signIn("sovereignty-b@example.test");
  const otherGrants = await call("/v1/account/support-access");
  assert.deepEqual(otherGrants.data.grants, []);
  assert.equal((await call("/v1/account/support-access/" + grantId, { method: "DELETE" })).status, 404);

  await signIn("sovereignty-a@example.test");
  const adminHeaders = { authorization: "Bearer " + preview.bindings.ADMIN_TOKEN };
  assert.equal((await call("/v1/admin/commercial/support-access")).status, 401);
  assert.equal((await call("/v1/admin/commercial/sovereignty")).status, 401);
  const posture = await call("/v1/admin/commercial/sovereignty", { headers: adminHeaders });
  assert.equal(posture.status, 200);
  assert.equal(posture.data.content_access.credentials, false);
  assert.equal(posture.data.integration.zero_access, false);
  const adminView = await call("/v1/admin/commercial/support-access", { headers: adminHeaders });
  assert.equal(adminView.status, 200);
  const listed = adminView.data.grants.find((entry) => entry.id === grantId);
  assert.ok(listed);
  assert.equal(listed.scope, "integration_status");
  assert.doesNotMatch(JSON.stringify(adminView.data), new RegExp(preview.bindings.ADMIN_TOKEN));
  assert.equal((await call("/v1/admin/commercial/support-access", { method: "POST", body: {}, headers: adminHeaders })).status, 404);
  assert.equal((await call("/v1/admin/commercial/support-access/" + grantId + "/revoke", { method: "POST", headers: adminHeaders })).status, 200);

  const adminBox = await call("/v1/admin/commercial/glassbox", { headers: adminHeaders });
  assert.equal(adminBox.status, 200);
  assert.ok(Array.isArray(adminBox.data.events));
  assert.doesNotMatch(JSON.stringify(adminBox.data), /Investigating a connection error/);

  const gated = await call("/v1/account/sovereignty/deployment", {
    method: "POST", body: { mode: "byoc", provider: "composio", region: "eu-west-1", key_custody: "customer-managed" },
  });
  assert.equal(gated.status, 409);
});

test("The sovereignty page is bilingual, makes no zero-access promise and names support limits", () => {
  for (const ar of [true, false]) {
    const page = sovereigntyPage({ baseUrl: "https://ai.example.com", ar });
    assert.match(page, ar ? /<html lang="ar" dir="rtl">/ : /<html lang="en" dir="ltr">/);
    assert.match(page, /\/v1\/deployment-options/);
    assert.match(page, ar ? /72/ : /72 hours/);
    assert.doesNotMatch(page, /zero-access guarantee|air-gapped operation is available|مضمونة بلا وصول/i);
  }
});

test("A BYOC deployment hostname is supported without loosening the default link origin", () => {
  const base = "https://composio.internal.example.com/api/v3.1";
  assert.equal(composioBaseUrl({ COMPOSIO_BASE_URL: base }), base);
  assert.equal(composioBaseUrl({ COMPOSIO_BASE_URL: "http://composio.internal.example.com/api/v3.1" }),
    "https://backend.composio.dev/api/v3.1");
  assert.equal(composioSafeLink("https://composio.internal.example.com/auth"), null);
  assert.equal(composioSafeLink("https://composio.internal.example.com/auth",
    "https://composio.internal.example.com"), "https://composio.internal.example.com/auth");
});
