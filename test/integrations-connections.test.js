import test from "node:test";
import assert from "node:assert/strict";
import { connectionAccount } from "../src/commercial/connections.js";
import { createLocalAdapter } from "../src/integrations/local.js";
import { marketplacePage } from "../src/web/marketplace.js";

const env = {
  COMPOSIO_CONNECTIONS_ENABLED: "true",
  COMPOSIO_CALLBACK_VERIFIER_CONFIGURED: "true",
  COMPOSIO_API_KEY: "mock",
  COMPOSIO_AUTH_CONFIGS: '{"gmail":"ac_gmail","zoho":"ac_zoho"}',
  DB: { prepare() { return { bind() { return { first: async () => ({ hits: 1 }) }; } }; } },
};
const request = (body) => new Request("https://example.com/v1/account/connections", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const gmailItem = {
  id: "ca_gmail",
  user_id: "mizan-hub:tenant_a",
  toolkit: { slug: "gmail" },
  auth_config: { id: "ac_gmail" },
  experimental: { account_type: "PRIVATE" },
  status: "ACTIVE",
};
const zohoItem = {
  id: "ca_zoho",
  user_id: "mizan-hub:tenant_a",
  toolkit: { slug: "zoho" },
  auth_config: { id: "ac_zoho" },
  experimental: { account_type: "PRIVATE" },
  status: "ACTIVE",
};

test("connection listing exposes every canonical app and maps Zoho toolkit slugs", async () => {
  let listed = 0;
  const result = await connectionAccount({
    env,
    account: { id: "tenant_a" },
    request: request({}),
  }, "list", async (url) => {
    listed++;
    assert.match(url, /\/connected_accounts\?/);
    return Response.json({
      items: [
        gmailItem,
        zohoItem,
        { ...zohoItem, id: "ca_other_tenant", user_id: "mizan-hub:tenant_b" },
      ],
    });
  });
  assert.equal(listed, 1);
  const data = await result.json();
  assert.equal(data.apps.length, 14);
  const enabled = Object.fromEntries(data.apps.map((app) => [app.id, app.enabled]));
  assert.equal(enabled.gmail, true);
  assert.equal(enabled.zohocrm, true);
  assert.equal(enabled.zohodesk, false);
  assert.deepEqual(data.connections, [
    { id: "ca_gmail", app: "gmail", status: "connected" },
    { id: "ca_zoho", app: "zohocrm", status: "connected" },
  ]);
});

test("connect accepts canonical ids and legacy aliases but never an unconfigured app", async () => {
  for (const app of ["zohocrm", "zoho"]) {
    const result = await connectionAccount({
      env,
      account: { id: "tenant_a" },
      request: request({ app }),
    }, "connect", async (url, options) => {
      assert.match(url, /\/connected_accounts\/link$/);
      assert.deepEqual(JSON.parse(options.body), {
        auth_config_id: "ac_zoho",
        user_id: "mizan-hub:tenant_a",
      });
      return Response.json({ redirect_url: "https://connect.composio.dev/link/example" });
    });
    assert.equal((await result.json()).redirect_url, "https://connect.composio.dev/link/example");
  }
  await assert.rejects(connectionAccount({
    env,
    account: { id: "tenant_a" },
    request: request({ app: "zohodesk" }),
  }, "connect", async () => {
    throw new Error("provider must not be called");
  }), { status: 400, code: "app_unavailable" });
});

test("completing a Zoho connection returns the canonical app id", async () => {
  let calls = 0;
  const result = await connectionAccount({
    env,
    account: { id: "tenant_a" },
    request: request({ session_uri: "session_zoho" }),
  }, "complete", async (url, options) => {
    calls++;
    if (calls === 1) {
      assert.match(url, /\/connected_accounts\/complete_auth$/);
      assert.deepEqual(JSON.parse(options.body), {
        session_uri: "session_zoho",
        user_id: "mizan-hub:tenant_a",
      });
      return Response.json({ connected_account_id: "ca_zoho" });
    }
    assert.match(url, /\/connected_accounts\/ca_zoho$/);
    return Response.json(zohoItem);
  });
  assert.equal(calls, 2);
  assert.deepEqual(await result.json(), { connected: true, app: "zohocrm" });
});

test("local adapter completes and owns connections for each configured app", async () => {
  const adapter = createLocalAdapter({
    apps: { gmail: "ac_gmail", zohocrm: "ac_zoho", zohobookings: "ac_bookings" },
  });
  const userId = adapter.userRef("tenant_a");
  const link = await adapter.link("ac_zoho", userId);
  assert.match(link.redirect_url, /^http:\/\/127\.0\.0\.1\/connect\//);
  const done = await adapter.complete(link.redirect_url, userId);
  const item = await adapter.get(done.connected_account_id);
  assert.equal(item.user_id, userId);
  assert.equal(item.toolkit.slug, "zoho");
  assert.equal(item.auth_config.id, "ac_zoho");
  assert.equal(adapter.isOwned(item, "tenant_a", adapter.configuredApps()), true);
  assert.equal(adapter.isOwned(item, "tenant_b", adapter.configuredApps()), false);
  assert.equal((await adapter.list(userId)).length, 1);

  const bookingsLink = await adapter.link("ac_bookings", userId);
  const bookingsDone = await adapter.complete(bookingsLink.redirect_url, userId);
  const bookings = await adapter.get(bookingsDone.connected_account_id);
  assert.equal(bookings.toolkit.slug, "zoho_bookings");
  assert.equal(adapter.isOwned(bookings, "tenant_a", adapter.configuredApps()), true);
});

test("local execution is app-aware and blocks read-only and unknown tools", async () => {
  const adapter = createLocalAdapter({ apps: { gmail: "ac_gmail", zohobookings: "ac_bookings" } });
  assert.deepEqual(await adapter.execute("GMAIL_GET_PROFILE", {}), {
    successful: true,
    data: { response: { emailAddress: "local@example.invalid", messagesTotal: 0, threadsTotal: 0 } },
  });
  const bookings = await adapter.execute("ZOHO_BOOKINGS_LIST_APPOINTMENTS", {});
  assert.equal(bookings.successful, true);
  assert.deepEqual(bookings.data.response, { appointments: [] });
  await assert.rejects(adapter.execute("ZOHO_BOOKINGS_CREATE_APPOINTMENT", { title: "secret-title" }),
    { status: 403, code: "read_only" });
  await assert.rejects(adapter.execute("UNKNOWN_TOOL", {}), { status: 403, code: "tool_not_allowed" });
  const profile = await adapter.execute("ZOHO_GET_PROFILE", { token: "sk_live_never_return_me" });
  assert.equal(profile.successful, true);
  assert.doesNotMatch(JSON.stringify(profile), /never_return_me/);
});

test("account connections list Zoho MCP through the canonical app mapping", async () => {
  const mcpEnv = {
    ENVIRONMENT: "production",
    MIZAN_INTEGRATION_PROVIDER: "zoho-mcp",
    ZOHO_MCP_URL: "https://mcp.example.test/mcp/message",
    ZOHO_OWNER_TENANT: "tenant_owner",
    DB: env.DB,
  };
  const result = await connectionAccount({
    env: mcpEnv,
    account: { id: "tenant_owner" },
    request: request({}),
  }, "list");
  const data = await result.json();
  assert.equal(data.apps.length, 14);
  const enabled = Object.fromEntries(data.apps.map((app) => [app.id, app.enabled]));
  assert.equal(enabled.zohocrm, true);
  assert.equal(enabled.gmail, false);
  assert.deepEqual(data.connections, [{ id: "owner", app: "zohocrm", status: "connected" }]);
});

test("marketplace UI integration names come from the canonical catalog", () => {
  const html = marketplacePage({ ar: false, baseUrl: "https://example.com" });
  for (const name of [
    "Gmail", "Google Sheets", "Google Drive", "GitHub", "Telegram",
    "WhatsApp Business", "Facebook / Messenger", "Instagram",
    "Zoho CRM", "Zoho Desk", "Zoho Bookings", "Zoho Books", "Zoho Billing", "Zoho Mail",
  ]) {
    assert.ok(html.includes(name), "missing integration name " + name);
  }
});
