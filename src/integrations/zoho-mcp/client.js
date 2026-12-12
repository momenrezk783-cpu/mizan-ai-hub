// Minimal MCP client for a remote Streamable-HTTP MCP server.
//
// Implements only what progressive discovery needs: initialize, tools/list and tools/call.
// It is provider-agnostic: nothing here knows about Zoho. The endpoint and its authorization
// header arrive from the caller (worker env or local config) and are never logged, echoed in
// errors, or returned to a model.

const PROTOCOL_VERSION = "2025-06-18";
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_BODY_BYTES = 1_048_576;

function parseBody(text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  // Streamable HTTP may answer as server-sent events; take the last data: frame.
  const frames = trimmed.split("\n").filter((line) => line.startsWith("data:"));
  for (const frame of frames.reverse()) {
    const data = frame.slice(5).trim();
    if (data && data !== "[DONE]") {
      try { return JSON.parse(data); } catch { /* keep looking */ }
    }
  }
  return null;
}

function redact(message, url) {
  let text = String(message ?? "");
  if (url) text = text.split(url).join("<mcp-endpoint>");
  return text.replace(/https?:\/\/\S+/g, "<url>").slice(0, 300);
}

export function mcpConfigured(env = {}) {
  return typeof env.ZOHO_MCP_URL === "string" && env.ZOHO_MCP_URL.trim() !== "";
}

/**
 * Creates a client bound to one endpoint. `fetchImpl` is injectable for contract tests.
 * `token` is optional: some endpoints authenticate by the secret in the URL itself, in which
 * case no header is sent. Either way the URL and token are never logged or returned.
 * Every call opens its own session (initialize is cheap and stateless here) so a dropped
 * session id never leaks between tenants or requests.
 */
export function createMcpClient({ url, token, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  if (typeof url !== "string" || !url.startsWith("https://")) throw new TypeError("MCP endpoint must be an https URL");
  if (token !== undefined && token !== null && typeof token !== "string") throw new TypeError("MCP token must be a string");

  const baseHeaders = Object.freeze({
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
    ...(token ? { authorization: "Bearer " + token } : {}),
  });

  async function post(payload, sessionId) {
    const headers = { ...baseHeaders, ...(sessionId ? { "mcp-session-id": sessionId } : {}) };
    let response;
    try {
      response = await fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const code = error?.name === "TimeoutError" ? "mcp_timeout" : "mcp_unreachable";
      const failure = new Error(code);
      failure.code = code;
      throw failure;
    }
    return response;
  }

  async function readJson(response) {
    const text = await response.text();
    if (text.length > MAX_BODY_BYTES) throw Object.assign(new Error("mcp_response_too_large"), { code: "mcp_response_too_large" });
    return parseBody(text);
  }

  async function open() {
    const response = await post({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "mizan-ai-hub", version: "1.0.0" } },
    });
    if (!response.ok) throw Object.assign(new Error("mcp_initialize_failed"), { code: "mcp_initialize_failed", status: response.status });
    const sessionId = response.headers.get("mcp-session-id") ?? undefined;
    const body = await readJson(response);
    if (body?.error) throw Object.assign(new Error("mcp_initialize_failed"), { code: "mcp_initialize_failed" });
    // Notify completion; a failure here is not fatal for stateless servers.
    await post({ jsonrpc: "2.0", method: "notifications/initialized" }, sessionId).catch(() => null);
    return { sessionId, serverInfo: body?.result?.serverInfo ?? null, protocolVersion: body?.result?.protocolVersion ?? null };
  }

  let sequence = 1;
  return Object.freeze({
    async listTools() {
      const { sessionId } = await open();
      const response = await post({ jsonrpc: "2.0", id: ++sequence, method: "tools/list", params: {} }, sessionId);
      const body = await readJson(response);
      if (body?.error) throw Object.assign(new Error("mcp_tools_list_failed"), { code: "mcp_tools_list_failed" });
      return body?.result?.tools ?? [];
    },
    async callTool(name, args = {}) {
      if (typeof name !== "string" || !name) throw new TypeError("tool name is required");
      const { sessionId } = await open();
      const response = await post({ jsonrpc: "2.0", id: ++sequence, method: "tools/call", params: { name, arguments: args } }, sessionId);
      const body = await readJson(response);
      if (body?.error) throw Object.assign(new Error("mcp_tool_call_failed"), { code: "mcp_tool_call_failed" });
      const result = body?.result ?? {};
      const text = (result.content ?? []).map((part) => part?.text ?? "").join("\n");
      if (result.isError) {
        throw Object.assign(new Error(redact(text, url) || "mcp_tool_error"), { code: "mcp_tool_error", toolError: true });
      }
      try { return JSON.parse(text); } catch { return text; }
    },
    async health() {
      try {
        const { serverInfo } = await open();
        return { reachable: true, server: serverInfo?.name ?? null, version: serverInfo?.version ?? null };
      } catch (error) {
        return { reachable: false, code: error?.code ?? "mcp_unreachable" };
      }
    },
  });
}

/** Reads the MCP endpoint and token from the worker env. Never returns the values. */
export function mcpClientFromEnv(env, { fetchImpl, timeoutMs } = {}) {
  if (!mcpConfigured(env)) return null;
  return createMcpClient({ url: env.ZOHO_MCP_URL, token: env.ZOHO_MCP_TOKEN, fetchImpl, timeoutMs });
}
