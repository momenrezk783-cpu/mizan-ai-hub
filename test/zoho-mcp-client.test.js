import test from "node:test";
import assert from "node:assert/strict";
import { createMcpClient } from "../src/integrations/zoho-mcp/client.js";
import { mockMcpServer } from "./zoho-mcp-fixtures.js";

const url = "https://mcp.example.test/mcp/message";
const token = "secret-token-value";

function client(server, options = {}) {
  return createMcpClient({ url, token, fetchImpl: server.fetchImpl, timeoutMs: 50, ...options });
}

const echo = {
  name: "Echo_tool",
  handler: (args) => ({ status: "success", data: { echoed: args.value } }),
};

test("MCP client lists tools and calls one, speaking the real JSON-RPC shapes", async () => {
  const server = mockMcpServer({ tools: { Echo_tool: echo } });
  const mcp = client(server);
  const tools = await mcp.listTools();
  assert.deepEqual(tools.map((tool) => tool.name), ["Echo_tool"]);
  const result = await mcp.callTool("Echo_tool", { value: 7 });
  assert.equal(result.status, "success");
  assert.equal(result.data.echoed, 7);
});

test("MCP client health reports reachability without exposing the endpoint", async () => {
  const server = mockMcpServer({ tools: { Echo_tool: echo } });
  const health = await client(server).health();
  assert.equal(health.reachable, true);
  assert.equal(health.server, "mock-zoho");
});

test("an unreachable server and a timeout surface as coded failures, never the URL or token", async () => {
  for (const behavior of [{ down: true }, { slow: true }]) {
    const server = mockMcpServer({ tools: { Echo_tool: echo }, behavior });
    const mcp = client(server);
    await assert.rejects(mcp.listTools(), (error) => {
      assert.match(error.code, /^mcp_(unreachable|timeout)$/);
      assert.ok(!String(error.message).includes(url));
      assert.ok(!String(error.message).includes(token));
      return true;
    });
    const health = await mcp.health();
    assert.equal(health.reachable, false);
    assert.ok(!JSON.stringify(health).includes(token));
  }
});

test("a provider tool error is raised as a tool error, and required configuration is enforced", async () => {
  const server = mockMcpServer({ tools: { Echo_tool: echo }, behavior: { failCall: (name) => name === "Echo_tool" } });
  await assert.rejects(client(server).callTool("Echo_tool", {}), (error) => error.code === "mcp_tool_error");
  assert.throws(() => createMcpClient({ url: "http://insecure.test", token }), /https/);
  assert.throws(() => createMcpClient({ url, token: 42 }), /token/);
  // A keyless endpoint (secret embedded in the URL) is allowed and sends no auth header.
  const keyless = createMcpClient({ url, fetchImpl: server.fetchImpl });
  assert.equal((await keyless.listTools()).length, 1);
});
