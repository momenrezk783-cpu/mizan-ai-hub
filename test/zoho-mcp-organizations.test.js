import test from "node:test";
import assert from "node:assert/strict";
import { createOrganizationResolver } from "../src/integrations/zoho-mcp/organizations.js";

// A tiny client: executeTool returns whatever the per-product organization list holds.
function orgClient(byProduct) {
  const calls = [];
  return {
    calls,
    async callTool(name, args) {
      calls.push({ name, args });
      const product = args.body.service_name;
      if (byProduct[product] === "error") throw Object.assign(new Error("provider error"), { code: "mcp_tool_error" });
      return { status: "success", data: { organizations: byProduct[product] ?? [] } };
    },
  };
}

test("Books and Billing organizations are discovered separately and never shared", async () => {
  const client = orgClient({
    ZohoBooks: [{ organization_id: "books-org-1" }],
    ZohoBilling: [{ organization_id: "billing-org-9" }],
  });
  const resolver = createOrganizationResolver();
  const books = await resolver.resolve("scope-a", "ZohoBooks", client);
  const billing = await resolver.resolve("scope-a", "ZohoBilling", client);
  assert.equal(books, "books-org-1");
  assert.equal(billing, "billing-org-9");
  assert.notEqual(books, billing);
  // each product was queried through its own operation
  assert.ok(client.calls.some((c) => c.args.body.tool_name === "ZohoBooks_list_organizations"));
  assert.ok(client.calls.some((c) => c.args.body.tool_name === "ZohoBilling_List_all_Organizations"));
});

test("a product with no organization reports organization_required, not a false success", async () => {
  const resolver = createOrganizationResolver();
  await assert.rejects(resolver.resolve("scope-a", "ZohoBooks", orgClient({ ZohoBooks: [] })),
    (error) => error.code === "organization_required" && error.extra.product === "ZohoBooks");
});

test("multiple organizations are ambiguous and require configuration", async () => {
  const resolver = createOrganizationResolver();
  await assert.rejects(resolver.resolve("scope-a", "ZohoBooks", orgClient({ ZohoBooks: [{ organization_id: "org-aaa" }, { organization_id: "org-bbb" }] })),
    (error) => error.code === "organization_ambiguous");
});

test("a configured trusted organization wins, and an expired connection surfaces explicitly", async () => {
  const resolver = createOrganizationResolver({ configured: (scope, product) => (product === "ZohoBooks" && scope === "scope-a" ? "trusted-org" : undefined) });
  assert.equal(await resolver.resolve("scope-a", "ZohoBooks", orgClient({})), "trusted-org");
  await assert.rejects(resolver.resolve("scope-a", "ZohoBilling", orgClient({ ZohoBilling: "error" })),
    (error) => error.code === "organization_required");
});

test("the mail account id is resolved from the connection, preferring the primary account", async () => {
  const client = {
    async callTool(name, args) {
      assert.equal(args.body.tool_name, "ZohoMail_list_accounts");
      return { status: "success", data: { data: { primaryAccount: { accountId: "primary-mail" }, accounts: [{ accountId: "secondary-mail" }] } } };
    },
  };
  const resolver = createOrganizationResolver();
  assert.equal(await resolver.resolveMailAccount("scope-a", client), "primary-mail");
});

test("discovery is cached per scope and product, and organization ids never appear in errors", async () => {
  const client = orgClient({ ZohoBooks: [{ organization_id: "books-org-1" }], ZohoBilling: [] });
  const resolver = createOrganizationResolver();
  await resolver.resolve("scope-a", "ZohoBooks", client);
  const before = client.calls.length;
  await resolver.resolve("scope-a", "ZohoBooks", client);
  assert.equal(client.calls.length, before); // served from cache
  // a different scope does not reuse another scope's cache
  await resolver.resolve("scope-b", "ZohoBooks", client);
  assert.equal(client.calls.length, before + 1);
  try {
    await resolver.resolve("scope-a", "ZohoBilling", client);
  } catch (error) {
    assert.ok(!String(error.message).includes("books-org-1"));
    assert.ok(!JSON.stringify(error.extra).includes("books-org-1"));
  }
});
