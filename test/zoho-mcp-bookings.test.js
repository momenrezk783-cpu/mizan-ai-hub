import test from "node:test";
import assert from "node:assert/strict";
import {
  authorize, CAPABILITIES, discoverCapabilities, runCapability,
} from "../src/integrations/zoho-mcp/capabilities.js";
import { createMcpClient } from "../src/integrations/zoho-mcp/client.js";
import { mockMcpServer } from "./zoho-mcp-fixtures.js";

const url = "https://mcp.example.test/mcp/message";

function bookingsTools({ extra = [] } = {}) {
  const names = [
    "ZohoMCP_listTools", "ZohoMCP_getSchema", "ZohoMCP_executeTool",
    "ZohoBookings_listAppointments", "ZohoBookings_getAppointment",
    "ZohoBookings_listServices", "ZohoBookings_listAvailableSlots",
    ...extra,
  ];
  const tools = {};
  for (const name of names) {
    if (name === "ZohoMCP_listTools") {
      tools[name] = { name, handler: () => ({ tools: names.map((n) => ({ name: n })), has_more: false }) };
    } else if (name === "ZohoMCP_getSchema") {
      tools[name] = { name, handler: (args) => Object.fromEntries((args.query_params?.tool_names ?? [])
        .map((tool) => [tool, { name: tool, inputSchema: { type: "object" } }])) };
    } else {
      tools[name] = { name, handler: (args) => ({ status: "success", data: { tool: name, echoed: args } }) };
    }
  }
  return tools;
}

function clientFor(server) {
  return createMcpClient({ url, token: "t", fetchImpl: server.fetchImpl });
}

test("Zoho Bookings capabilities are registered read-only with no write or delete", () => {
  const entries = Object.entries(CAPABILITIES).filter(([, spec]) => spec.service === "ZohoBookings");
  assert.ok(entries.length >= 3);
  for (const [name, spec] of entries) {
    assert.equal(spec.effect, "read", name + " must be read-only");
    assert.equal(authorize(name).effect, "read");
  }
  assert.ok(CAPABILITIES["bookings.appointment_lookup"].tools.includes("ZohoBookings_listAppointments"));
  assert.ok(CAPABILITIES["bookings.appointment_lookup"].tools.includes("ZohoBookings_getAppointment"));
  assert.ok(CAPABILITIES["bookings.availability_lookup"].tools.includes("ZohoBookings_listAvailableSlots"));
  for (const [name, spec] of entries) {
    for (const candidate of spec.tools) {
      assert.doesNotMatch(candidate, /create|update|delete|cancel|reschedule/i, name + " must not expose a mutating tool");
    }
  }
});

test("a Zoho Bookings read runs through the first discovered provider tool", async () => {
  const server = mockMcpServer({ tools: bookingsTools() });
  const result = await runCapability(clientFor(server), "bookings.appointment_lookup", {});
  assert.equal(result.capability, "bookings.appointment_lookup");
  assert.equal(result.provider_tool, "ZohoBookings_listAppointments");
  assert.equal(result.effect, "read");
  assert.equal(result.status, "success");
});

test("Zoho Bookings mutation attempts are refused before reaching the provider", async () => {
  const server = mockMcpServer({ tools: bookingsTools() });
  const client = clientFor(server);
  for (const capability of [
    "bookings.appointment_create",
    "bookings.appointment_update",
    "bookings.appointment_cancel",
  ]) {
    await assert.rejects(runCapability(client, capability, {}, { policy: { granted: [capability], approvals: [capability] } }),
      { code: "capability_not_found" });
  }
  assert.equal(server.calls.length, 0);
});

test("discovery reports Bookings availability only when a read tool is exposed", async () => {
  const available = await discoverCapabilities(clientFor(mockMcpServer({ tools: bookingsTools() })));
  assert.equal(available["bookings.appointment_lookup"].available, true);
  assert.equal(available["bookings.appointment_lookup"].effect, "read");
  assert.equal(available["bookings.availability_lookup"].available, true);

  const missing = await discoverCapabilities(clientFor(mockMcpServer({ tools: zohoMcpOnly() })));
  assert.equal(missing["bookings.appointment_lookup"].available, false);
});

function zohoMcpOnly() {
  const names = ["ZohoMCP_listTools", "ZohoMCP_getSchema", "ZohoMCP_executeTool"];
  const tools = {};
  for (const name of names) {
    tools[name] = name === "ZohoMCP_listTools"
      ? { name, handler: () => ({ tools: names.map((n) => ({ name: n })), has_more: false }) }
      : { name, handler: () => ({ status: "success", data: {} }) };
  }
  return tools;
}
