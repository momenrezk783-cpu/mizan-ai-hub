// Live read-only acceptance probe against the connected Zoho MCP server.
//
// Runs only when ZOHO_MCP_URL is set (never in CI). It proves the full
// loop: connect -> discover a tool -> fetch its schema -> execute one read -> receive a
// result -> record metadata-only evidence. It performs no create, update, delete or send.
//
//   node scripts/zoho-mcp-live.mjs
//
// The endpoint (and an optional token) are read from the environment and never printed.

import { createMcpClient } from "../src/integrations/zoho-mcp/client.js";
import { discoverCapabilities, runCapability } from "../src/integrations/zoho-mcp/capabilities.js";
import { recordGlassBoxEvent } from "../src/sovereignty/glassbox.js";
import { previewRuntime } from "./preview-runtime.mjs";

if (!process.env.ZOHO_MCP_URL) {
  console.log("skipped: set ZOHO_MCP_URL (and ZOHO_MCP_TOKEN if the endpoint needs one) to run the live read-only probe");
  process.exit(0);
}

const client = createMcpClient({ url: process.env.ZOHO_MCP_URL, token: process.env.ZOHO_MCP_TOKEN });
const preview = await previewRuntime();
const db = preview.db;
const tenantId = "tenant-owner-live";
await db.prepare("INSERT OR IGNORE INTO tenants (id, slug, name, email) VALUES (?, ?, ?, ?)")
  .bind(tenantId, tenantId, "Owner", "owner@example.test").run();

const health = await client.health();
console.log("connect:", health.reachable ? "ok (" + health.server + ")" : "FAILED " + health.code);

const caps = await discoverCapabilities(client);
for (const [name, info] of Object.entries(caps)) {
  console.log("  capability", name.padEnd(26), info.available ? "available via " + info.provider_tool : "unavailable");
}

const target = Object.entries(caps).find(([, info]) => info.available && info.effect === "read");
if (!target) { console.log("no read capability available; stopping"); preview.runtime.dispose(); process.exit(0); }
const [capName] = target;
const readArgs = capName === "mail.read" ? { path_variables: { accountId: process.env.ZOHO_MAIL_ACCOUNT_ID }, query_params: { limit: 1 } } : capName.startsWith("billing.") ? { query_params: { organization_id: process.env.ZOHO_BILLING_ORG_ID, page: 1, per_page: 1, filter_by: "Status.All" } } : capName === "desk.ticket_lookup" ? { query_params: { limit: 1 } } : capName === "books.payment_status" ? { query_params: { organization_id: process.env.ZOHO_BOOKS_ORG_ID, per_page: 1 } } : {};

try {
  const result = await runCapability(client, capName, readArgs);
  console.log("read:", result.provider_tool, "->", result.status, "| duration_ms", result.duration_ms);
  await recordGlassBoxEvent(db, {
    tenantId, event: "tool.succeeded", actor_type: "system", tool_id: capName.replace(/[^a-z0-9_]/g, "_"),
    provider: "zoho_mcp", status: "succeeded", permission_scope: "zoho.read",
  });
} catch (error) {
  // The connection may be present while the provider still refuses the operation.
  console.log("read:", capName, "->", error.code ?? "error", "|", String(error.message).slice(0, 120));
  await recordGlassBoxEvent(db, {
    tenantId, event: "tool.failed", actor_type: "system", tool_id: capName.replace(/[^a-z0-9_]/g, "_"),
    provider: "zoho_mcp", status: "failed", permission_scope: "zoho.read",
    error_code: /^[a-z][a-z0-9_]{1,64}$/.test(error.code ?? "") ? error.code : "tool_error",
  });
}
const evidence = await db.prepare("SELECT event, provider, status FROM glassbox_events WHERE tenant_id = ?").bind(tenantId).all();
console.log("glass box evidence rows:", evidence.results.length, "|", evidence.results.map((row) => row.event).join(","));
const serialized = JSON.stringify(evidence.results);
console.log("no secret or record data in evidence:", !serialized.includes(process.env.ZOHO_MCP_TOKEN ?? "\u0000") && !serialized.includes("Leads"));

preview.runtime.dispose();
