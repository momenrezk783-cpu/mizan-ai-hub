// In-memory MCP server used by the Zoho MCP adapter tests. It speaks the same JSON-RPC
// shapes as mizan-zoho-server (initialize, tools/list, tools/call) without any network.

export function mockMcpServer({ tools = {}, behavior = {} } = {}) {
  const calls = [];
  const sessions = new Set();
  let sessionSeq = 0;

  const json = (body, status = 200, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

  async function fetchImpl(url, init = {}) {
    const payload = JSON.parse(init.body);
    const session = init.headers["mcp-session-id"];
    if (behavior.down) throw new TypeError("fetch failed");
    if (behavior.slow) { const error = new Error("timeout"); error.name = "TimeoutError"; throw error; }
    if (payload.method === "initialize") {
      const id = "mock-session-" + (++sessionSeq);
      sessions.add(id);
      return json({ jsonrpc: "2.0", id: payload.id,
        result: { protocolVersion: "2025-06-18", serverInfo: { name: "mock-zoho", version: "1.0.0" }, capabilities: { tools: {} } } },
        200, { "mcp-session-id": id });
    }
    if (payload.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (!session || !sessions.has(session)) return json({ error: { code: -32000, message: "session required" } }, 400);
    if (behavior.failList && payload.method === "tools/list") {
      return json({ jsonrpc: "2.0", id: payload.id, error: { code: -32603, message: "internal error" } });
    }
    if (payload.method === "tools/list") {
      const list = Object.values(tools).map((tool) => ({ name: tool.name, description: tool.description ?? "", inputSchema: tool.inputSchema ?? {} }));
      return json({ jsonrpc: "2.0", id: payload.id, result: { tools: list } });
    }
    if (behavior.failSchema && payload.method === "tools/call" && payload.params?.name === "ZohoMCP_getSchema") {
      return json({ jsonrpc: "2.0", id: payload.id, result: { isError: true, content: [{ type: "text", text: "schema provider error" }] } });
    }
    if (payload.method === "tools/call") {
      const { name, arguments: args } = payload.params;
      calls.push({ name, args });
      const tool = tools[name];
      if (!tool) {
        return json({ jsonrpc: "2.0", id: payload.id, result: { isError: true, content: [{ type: "text", text: "Tool not found: " + name }] } });
      }
      if (behavior.failCall && behavior.failCall(name)) {
        return json({ jsonrpc: "2.0", id: payload.id, result: { isError: true, content: [{ type: "text", text: "provider error" }] } });
      }
      const output = tool.handler ? tool.handler(args) : { status: "success", data: { ok: true } };
      return json({ jsonrpc: "2.0", id: payload.id, result: { content: [{ type: "text", text: JSON.stringify(output) }] } });
    }
    return json({ jsonrpc: "2.0", id: payload.id, error: { code: -32601, message: "method not found" } });
  }

  return { fetchImpl, calls, tools };
}
