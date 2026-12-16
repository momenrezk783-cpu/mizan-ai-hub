import test from "node:test";
import assert from "node:assert/strict";
import { composioAdapter, composioConfig, composioOwnership } from "../src/integrations/composio.js";
import { createIdempotencyStore } from "../src/integrations/safety.js";

const base = {
  COMPOSIO_CONNECTIONS_ENABLED: "true",
  COMPOSIO_CALLBACK_VERIFIER_CONFIGURED: "true",
  COMPOSIO_API_KEY: "mock",
};

test("Composio auth config keys are normalized to canonical app ids", () => {
  const config = composioConfig({
    ...base,
    COMPOSIO_AUTH_CONFIGS: JSON.stringify({
      gmail: "ac_gmail",
      zoho: "ac_zoho",
      zoho_books: "ac_books",
      zoho_desk: "ac_desk",
      untrusted: "ac_untrusted",
      "not a valid id": "ac_invalid",
    }),
  });
  assert.deepEqual(config, {
    gmail: "ac_gmail",
    zohodesk: "ac_desk",
    zohocrm: "ac_zoho",
    zohobooks: "ac_books",
  });
});

test("a canonical auth config key wins over a toolkit alias", () => {
  const config = composioConfig({
    ...base,
    COMPOSIO_AUTH_CONFIGS: JSON.stringify({ zohocrm: "ac_canonical", zoho: "ac_alias" }),
  });
  assert.deepEqual(config, { zohocrm: "ac_canonical" });
  // A malformed canonical key fails closed instead of falling back to an alias.
  const invalid = composioConfig({
    ...base,
    COMPOSIO_AUTH_CONFIGS: JSON.stringify({ zohocrm: "bad config id!", zoho: "ac_alias" }),
  });
  assert.deepEqual(invalid, {});
});

test("Composio configuration stays fail-closed", () => {
  assert.deepEqual(composioConfig({}), {});
  assert.deepEqual(composioConfig({ ...base, COMPOSIO_CONNECTIONS_ENABLED: "false", COMPOSIO_AUTH_CONFIGS: '{"gmail":"ac_gmail"}' }), {});
  assert.deepEqual(composioConfig({ ...base, COMPOSIO_CALLBACK_VERIFIER_CONFIGURED: "false", COMPOSIO_AUTH_CONFIGS: '{"gmail":"ac_gmail"}' }), {});
  assert.deepEqual(composioConfig({ ...base, COMPOSIO_AUTH_CONFIGS: "not json" }), {});
  assert.deepEqual(composioConfig({ ...base, COMPOSIO_AUTH_CONFIGS: '{"gmail":"ac_gmail"}' }), { gmail: "ac_gmail" });
});

test("ownership resolves the real Zoho CRM toolkit slug to the canonical app id", () => {
  const config = { zohocrm: "ac_zoho" };
  const item = {
    id: "ca_example",
    user_id: "mizan-hub:tenant_a",
    toolkit: { slug: "zoho" },
    auth_config: { id: "ac_zoho" },
    experimental: { account_type: "PRIVATE" },
    status: "ACTIVE",
  };
  assert.equal(composioOwnership(item, "tenant_a", config), true);
  assert.equal(composioOwnership({ ...item, toolkit: { slug: "ZOHO" } }, "tenant_a", config), true);
  assert.equal(composioOwnership({ ...item, user_id: "mizan-hub:tenant_b" }, "tenant_a", config), false);
  assert.equal(composioOwnership({ ...item, experimental: { account_type: "SHARED" } }, "tenant_a", config), false);
  assert.equal(composioOwnership({ ...item, auth_config: { id: "ac_other" } }, "tenant_a", config), false);
  assert.equal(composioOwnership(item, "tenant_a", { gmail: "ac_gmail" }), false);
  // Callers that still pass a raw, unnormalized config keep working.
  assert.equal(composioOwnership(item, "tenant_a", { zoho: "ac_zoho" }), true);
});

const adapterEnv = {
  COMPOSIO_CONNECTIONS_ENABLED: "true",
  COMPOSIO_CALLBACK_VERIFIER_CONFIGURED: "true",
  COMPOSIO_API_KEY: "mock",
  COMPOSIO_AUTH_CONFIGS: JSON.stringify({
    gmail: "ac_gmail",
    zohocrm: "ac_zoho",
    zohobookings: "ac_bookings",
  }),
};

test("Composio tool execution retries transient read failures", async () => {
  let calls = 0;
  const adapter = composioAdapter(adapterEnv, async (url) => {
    assert.match(url, /\/tools\/execute\/GMAIL_GET_PROFILE$/);
    calls++;
    if (calls < 3) return new Response("unavailable", { status: 503 });
    return Response.json({ successful: true, data: { response: { emailAddress: "a@example.invalid" } } });
  }, { retry: { attempts: 3, baseDelayMs: 1, sleep: async () => {} } });
  const result = await adapter.execute("GMAIL_GET_PROFILE", {
    connected_account_id: "ca_gmail",
    user_id: "mizan-hub:tenant_a",
    arguments: {},
  });
  assert.equal(calls, 3);
  assert.deepEqual(result, { successful: true, data: { response: { emailAddress: "a@example.invalid" } } });
});

test("Composio writes require a key, dedupe repeated calls and never auto-retry", async () => {
  const payload = {
    connected_account_id: "ca_zoho",
    user_id: "mizan-hub:tenant_a",
    arguments: { last_name: "Example", email: "example@example.invalid" },
    idempotency_key: "idem-1",
  };
  let calls = 0;
  const adapter = composioAdapter(adapterEnv, async (url, options) => {
    calls++;
    const body = JSON.parse(options.body);
    assert.equal(Object.hasOwn(body, "idempotency_key"), false, "idempotency key is local only");
    return Response.json({ successful: true, data: { id: "contact_1" } });
  }, { store: createIdempotencyStore() });

  await assert.rejects(adapter.execute("ZOHO_CREATE_CONTACT", { ...payload, idempotency_key: undefined }),
    { status: 400, code: "idempotency_key_required" });
  assert.equal(calls, 0);

  const first = await adapter.execute("ZOHO_CREATE_CONTACT", payload);
  const second = await adapter.execute("ZOHO_CREATE_CONTACT", { ...payload });
  assert.equal(calls, 1);
  assert.deepEqual(first, { successful: true, data: { id: "contact_1" } });
  assert.deepEqual(second, first);

  // A second tenant using the same client key is a different idempotency domain.
  await adapter.execute("ZOHO_CREATE_CONTACT", { ...payload, user_id: "mizan-hub:tenant_b" });
  assert.equal(calls, 2);
});

test("a transient write failure is returned once without a duplicate mutation", async () => {
  let calls = 0;
  const adapter = composioAdapter(adapterEnv, async () => {
    calls++;
    return new Response("unavailable", { status: 503 });
  }, { store: createIdempotencyStore() });
  const payload = {
    connected_account_id: "ca_zoho",
    user_id: "mizan-hub:tenant_a",
    arguments: { last_name: "Example" },
    idempotency_key: "idem-fail",
  };
  await assert.rejects(adapter.execute("ZOHO_CREATE_CONTACT", payload), { status: 503, code: "provider_error" });
  await assert.rejects(adapter.execute("ZOHO_CREATE_CONTACT", payload), { status: 503, code: "provider_error" });
  assert.equal(calls, 1);
});

test("Composio execution fails closed for unknown tools and read-only Zoho Bookings writes", async () => {
  let calls = 0;
  const adapter = composioAdapter(adapterEnv, async () => {
    calls++;
    return Response.json({ successful: true, data: {} });
  }, { store: createIdempotencyStore() });
  await assert.rejects(adapter.execute("UNKNOWN_TOOL", {}), { status: 403, code: "tool_not_allowed" });
  await assert.rejects(adapter.execute("ZOHO_BOOKINGS_CREATE_APPOINTMENT", {
    connected_account_id: "ca_bookings",
    user_id: "mizan-hub:tenant_a",
    arguments: {},
    idempotency_key: "idem-booking",
  }), { status: 403, code: "read_only" });
  assert.equal(calls, 0);
  const read = await adapter.execute("ZOHO_BOOKINGS_LIST_APPOINTMENTS", {
    connected_account_id: "ca_bookings",
    user_id: "mizan-hub:tenant_a",
    arguments: {},
  });
  assert.equal(read.successful, true);
  assert.equal(calls, 1);
});
